import React, { useState, useMemo, useEffect } from 'react';
import { Calendar, Filter, Printer, Users, X, Loader2, CheckSquare } from 'lucide-react';
import { User, PLH_AREAS, UnitType } from '../types';
import { StorageService } from '../services/storage';
import { GoogleSheetsService } from '../services/googleSheets';
import { formatJakartaDisplayDate, getJakartaDateString } from '../utils/dateHelper';
import { getMondayOfWeek, getSundayOfWeek } from '../utils/masjidRolling';
import {
  AdminPdfSectionKey,
  generateAdminCustomReportPdf,
  generateWorkOrderSummaryPdf,
  printHtmlAsPdf,
} from '../utils/pdfGenerator';

export interface WorkOrderPdfFilterModalProps {
  isOpen: boolean;
  onClose: () => void;
  allUsers: User[];
  onRefreshFromStorage?: () => void;
  initialDivision?: 'Semua' | 'OB' | 'PLH';
  lockedDivision?: 'OB' | 'PLH';
  initialUnit?: string;
  lockedUnit?: string;
  initialStatus?: string;
  initialStaffName?: string;
  lockedStaffUser?: User;
  initialStartDate?: string;
  initialEndDate?: string;
  initialPeriodType?: 'daily' | 'weekly' | 'monthly' | 'all';
  title?: string;
  // Admin custom multi-section PDF support
  enableSectionSelection?: boolean;
  initialSections?: AdminPdfSectionKey[];
  generatedByName?: string;
  isKepalaUnit?: boolean;
}

const OB_UNITS: UnitType[] = ['TK', 'SD', 'SMP', 'Pelangi Direktorat', 'Ar Razi', 'Khaldun'];

const DEFAULT_ADMIN_SECTIONS: AdminPdfSectionKey[] = [
  'ringkasan_kpi',
  'nilai_kordinator',
  'work_order',
  'job_bareng',
];

interface SectionOptionDef {
  id: AdminPdfSectionKey;
  label: string;
  desc: string;
  icon: string;
}

const ADMIN_SECTION_OPTIONS: SectionOptionDef[] = [
  {
    id: 'ringkasan_kpi',
    label: 'Ringkasan Eksekutif & KPI',
    desc: 'Persentase selesai, rata-rata skor tim, & total kegiatan',
    icon: '📊',
  },
  {
    id: 'nilai_kordinator',
    label: 'Rata-rata Nilai Kordinator',
    desc: 'Rekap nilai kordinator, kepala unit, akumulasi & predikat',
    icon: '⭐',
  },
  {
    id: 'sop_kriteria',
    label: 'Rata-rata Kriteria SOP',
    desc: 'Skor 15 Standar Kebersihan OB & 4 Kriteria PLH',
    icon: '📋',
  },
  {
    id: 'work_order',
    label: 'Work Order Tugas',
    desc: 'Realisasi harian/mingguan/bulanan + link foto Drive',
    icon: '📝',
  },
  {
    id: 'job_bareng',
    label: 'Job Bareng & Insidental',
    desc: 'Daftar tugas tim, partisipasi & petugas selesai',
    icon: '🤝',
  },
  {
    id: 'inspeksi_silang',
    label: 'Inspeksi Silang (Peer)',
    desc: 'Hasil pengecekan silang, status temuan & catatan',
    icon: '🔍',
  },
  {
    id: 'dinas_luar',
    label: 'Rekap Dinas Luar',
    desc: 'Pengajuan, tujuan dinas & status persetujuan',
    icon: '✈️',
  },
  {
    id: 'pohon_plh',
    label: 'Monitoring Pohon (PLH)',
    desc: 'Status tahapan pohon & penanganan Divisi PLH',
    icon: '🌳',
  },
  {
    id: 'pekerjaan_tambahan_plh',
    label: 'Pekerjaan Tambahan PLH',
    desc: 'Rekap input pekerjaan tambahan PLH & berapa kali dilakukan',
    icon: '🛠️',
  },
];

function getMonthBounds(startYm: string, endYm: string): { start: string; end: string } {
  const safeStart = startYm || getJakartaDateString().substring(0, 7);
  const safeEnd = endYm && endYm >= safeStart ? endYm : safeStart;
  const [ey, em] = safeEnd.split('-').map(Number);
  const lastDay = ey && em ? new Date(ey, em, 0).getDate() : 31;
  return {
    start: `${safeStart}-01`,
    end: `${safeEnd}-${String(lastDay).padStart(2, '0')}`,
  };
}

function formatMonthIndonesian(ym: string): string {
  if (!ym || !ym.includes('-')) return ym;
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  try {
    return new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(
      new Date(y, m - 1, 1)
    );
  } catch {
    return ym;
  }
}

export const WorkOrderPdfFilterModal: React.FC<WorkOrderPdfFilterModalProps> = ({
  isOpen,
  onClose,
  allUsers,
  onRefreshFromStorage,
  initialDivision = 'Semua',
  lockedDivision,
  initialUnit = 'Semua',
  lockedUnit,
  initialStatus = 'Semua',
  initialStaffName,
  lockedStaffUser,
  initialStartDate,
  initialEndDate,
  initialPeriodType = 'daily',
  title = 'REKAP REALISASI WORK ORDER TUGAS',
  enableSectionSelection = false,
  initialSections,
  generatedByName,
  isKepalaUnit = false,
}) => {
  const todayStr = getJakartaDateString();
  const currentMonthStr = todayStr.substring(0, 7);

  const [periodType, setPeriodType] = useState<'daily' | 'weekly' | 'monthly' | 'all'>(initialPeriodType);
  const [dailyDate, setDailyDate] = useState<string>(initialStartDate || todayStr);
  const [weekStart, setWeekStart] = useState<string>(() => getMondayOfWeek());
  const [weekEnd, setWeekEnd] = useState<string>(() => getSundayOfWeek(getMondayOfWeek()));
  const [startMonth, setStartMonth] = useState<string>(currentMonthStr);
  const [endMonth, setEndMonth] = useState<string>(currentMonthStr);

  const [division, setDivision] = useState<'Semua' | 'OB' | 'PLH'>(lockedDivision || initialDivision);
  const [unitFilter, setUnitFilter] = useState<string>(lockedUnit || initialUnit || 'Semua');
  const [statusFilter, setStatusFilter] = useState<string>(initialStatus || 'Semua');
  const [categoryFilter, setCategoryFilter] = useState<'Semua' | 'Harian' | 'Mingguan' | 'Bulanan'>('Semua');
  const [selectedStaffNames, setSelectedStaffNames] = useState<string[]>(() => {
    if (lockedStaffUser) return [lockedStaffUser.name];
    if (initialStaffName && initialStaffName !== 'Semua') return [initialStaffName];
    return [];
  });
  const [selectedSections, setSelectedSections] = useState<AdminPdfSectionKey[]>(
    () => initialSections || DEFAULT_ADMIN_SECTIONS
  );
  const [isGenerating, setIsGenerating] = useState<boolean>(false);

  // Reset modal fields cleanly each time it opens
  useEffect(() => {
    if (!isOpen) return;
    setPeriodType(initialPeriodType);
    setDailyDate(initialStartDate || todayStr);
    if (initialPeriodType === 'weekly' && initialStartDate && initialEndDate) {
      setWeekStart(initialStartDate);
      setWeekEnd(initialEndDate);
    } else {
      const mon = getMondayOfWeek();
      setWeekStart(mon);
      setWeekEnd(getSundayOfWeek(mon));
    }
    if (initialStartDate && initialEndDate) {
      setStartMonth(initialStartDate.substring(0, 7));
      setEndMonth(initialEndDate.substring(0, 7));
    } else {
      setStartMonth(currentMonthStr);
      setEndMonth(currentMonthStr);
    }
    setDivision(lockedDivision || initialDivision);
    setUnitFilter(lockedUnit || initialUnit || 'Semua');
    setStatusFilter(initialStatus || 'Semua');
    setCategoryFilter('Semua');
    if (lockedStaffUser) {
      setSelectedStaffNames([lockedStaffUser.name]);
    } else if (initialStaffName && initialStaffName !== 'Semua') {
      setSelectedStaffNames([initialStaffName]);
    } else {
      setSelectedStaffNames([]);
    }
    setSelectedSections(
      initialSections && initialSections.length > 0 ? initialSections : DEFAULT_ADMIN_SECTIONS
    );
  }, [
    isOpen,
    initialPeriodType,
    initialStartDate,
    initialEndDate,
    lockedDivision,
    initialDivision,
    lockedUnit,
    initialUnit,
    initialStatus,
    initialStaffName,
    lockedStaffUser,
    initialSections,
    todayStr,
    currentMonthStr,
  ]);

  const effectiveDivision = lockedDivision || division;

  const unitOptions = useMemo(() => {
    if (effectiveDivision === 'OB') return OB_UNITS;
    if (effectiveDivision === 'PLH') return PLH_AREAS;
    return [...OB_UNITS, ...PLH_AREAS];
  }, [effectiveDivision]);

  const availableSections = useMemo(() => {
    return ADMIN_SECTION_OPTIONS.filter((sec) => {
      if ((sec.id === 'pohon_plh' || sec.id === 'pekerjaan_tambahan_plh') && (effectiveDivision === 'OB' || isKepalaUnit)) {
        return false;
      }
      return true;
    });
  }, [effectiveDivision, isKepalaUnit]);

  const sectionCounts = useMemo(() => {
    if (!isOpen || !enableSectionSelection) return {} as Partial<Record<AdminPdfSectionKey, number>>;
    const adhocLocal = StorageService.getAdhocDailyTasks();
    const adhocLogIds = new Set(adhocLocal.map((a) => `tl-adhoc-${a.id}`));
    const extraAdhocFromLogs = StorageService.getTaskLogs().filter(
      (l) =>
        !adhocLogIds.has(l.id) &&
        (l.id.toLowerCase().startsWith('tl-adhoc-') ||
          (l.taskId || '').toLowerCase().startsWith('adhoc-') ||
          (l.taskTitle || '').toLowerCase().includes('[tugas tambahan plh]'))
    ).length;

    return {
      nilai_kordinator: StorageService.getWeeklyScores().length,
      sop_kriteria: StorageService.getWeeklyScores().length,
      work_order: StorageService.getTaskLogs().length,
      job_bareng: StorageService.getJobBareng().length,
      inspeksi_silang: StorageService.getPeerInspections().length,
      dinas_luar: StorageService.getDinasRequests().length,
      pohon_plh: StorageService.getTreeWorkOrders().length,
      pekerjaan_tambahan_plh: adhocLocal.length + extraAdhocFromLogs,
    } as Partial<Record<AdminPdfSectionKey, number>>;
  }, [isOpen, enableSectionSelection]);

  const eligibleStaff = useMemo(() => {
    if (lockedStaffUser) return [lockedStaffUser];
    return (allUsers || [])
      .filter((u) => {
        if (u.role === 'admin' || u.role === 'kepala_unit') return false;
        if (u.status !== 'Aktif') return false;
        if (effectiveDivision !== 'Semua' && (u.division || 'OB') !== effectiveDivision) return false;
        if (unitFilter && unitFilter !== 'Semua') {
          const uUnit = (u.unit || '').trim();
          const uArea = (u.assignedArea || '').trim();
          if (uUnit !== unitFilter && uArea !== unitFilter && uUnit !== 'Semua Unit') {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allUsers, effectiveDivision, unitFilter, lockedStaffUser]);

  if (!isOpen) return null;

  const shiftDate = (daysOffset: number): string => {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    return getJakartaDateString(d);
  };

  const shiftMonth = (monthsOffset: number): string => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() + monthsOffset);
    return getJakartaDateString(d).substring(0, 7);
  };

  const previewPeriodText = (() => {
    if (periodType === 'daily') {
      return `Harian: ${formatJakartaDisplayDate(dailyDate || todayStr)}`;
    }
    if (periodType === 'weekly') {
      return `Mingguan: ${formatJakartaDisplayDate(weekStart)} s/d ${formatJakartaDisplayDate(weekEnd)}`;
    }
    if (periodType === 'monthly') {
      if (startMonth === endMonth) {
        return `Bulanan: ${formatMonthIndonesian(startMonth)}`;
      }
      return `Bulanan: ${formatMonthIndonesian(startMonth)} s/d ${formatMonthIndonesian(endMonth)}`;
    }
    return 'Semua Waktu (Keseluruhan Riwayat Tersimpan)';
  })();

  const toggleSection = (secId: AdminPdfSectionKey) => {
    setSelectedSections((prev) =>
      prev.includes(secId) ? prev.filter((s) => s !== secId) : [...prev, secId]
    );
  };

  const applyPreset = (
    sections: AdminPdfSectionKey[],
    suggestedPeriod?: 'daily' | 'weekly' | 'monthly' | 'all'
  ) => {
    const filtered = sections.filter(
      (s) => !((s === 'pohon_plh' || s === 'pekerjaan_tambahan_plh') && (effectiveDivision === 'OB' || isKepalaUnit))
    );
    setSelectedSections(filtered);
    if (suggestedPeriod) {
      setPeriodType(suggestedPeriod);
    }
  };

  const showEvalPeriodHint =
    enableSectionSelection &&
    periodType === 'daily' &&
    (selectedSections.includes('nilai_kordinator') || selectedSections.includes('sop_kriteria'));

  const handleDownload = async () => {
    if (isGenerating) return;
    if (enableSectionSelection && selectedSections.length === 0) return;

    let effectiveStart = '';
    let effectiveEnd = '';
    if (periodType === 'daily') {
      effectiveStart = dailyDate || todayStr;
      effectiveEnd = dailyDate || todayStr;
    } else if (periodType === 'weekly') {
      effectiveStart = weekStart <= weekEnd ? weekStart : weekEnd;
      effectiveEnd = weekEnd >= weekStart ? weekEnd : weekStart;
    } else if (periodType === 'monthly') {
      const bounds = getMonthBounds(startMonth, endMonth);
      effectiveStart = bounds.start;
      effectiveEnd = bounds.end;
    } else {
      effectiveStart = '';
      effectiveEnd = '';
    }

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const thresholdStr = getJakartaDateString(sevenDaysAgo);

    const needsFullHistory =
      periodType === 'all' ||
      periodType === 'monthly' ||
      (Boolean(effectiveStart) && effectiveStart < thresholdStr);

    if (needsFullHistory) {
      setIsGenerating(true);
      try {
        const res = await GoogleSheetsService.pullAllHistoryFromSheets();
        if (res.success && onRefreshFromStorage) {
          onRefreshFromStorage();
        }
      } catch (err) {
        console.warn('Pull full history before PDF failed:', err);
      } finally {
        setIsGenerating(false);
      }
    }

    const latestLogs = StorageService.getTaskLogs();
    const targetLogs = lockedStaffUser
      ? latestLogs.filter(
          (l) =>
            l.userId === lockedStaffUser.id ||
            (l.userName &&
              lockedStaffUser.name &&
              l.userName.trim().toLowerCase() === lockedStaffUser.name.trim().toLowerCase())
        )
      : latestLogs;
    const latestMasterTasks = StorageService.getMasterTasks();
    const latestJobBareng = StorageService.getJobBareng();
    const latestAdhocTasks = StorageService.getAdhocDailyTasks();
    const latestUsers = lockedStaffUser ? [lockedStaffUser] : StorageService.getUsers();

    const filePeriod =
      periodType === 'daily'
        ? `Harian_${effectiveStart}`
        : periodType === 'weekly'
        ? `Mingguan_${effectiveStart}_sd_${effectiveEnd}`
        : periodType === 'monthly'
        ? `Bulanan_${startMonth}${endMonth !== startMonth ? `_sd_${endMonth}` : ''}`
        : 'Semua_Waktu';

    const divSlug = effectiveDivision === 'OB' ? 'OB_OG' : effectiveDivision;
    const staffSlug = lockedStaffUser
      ? `_${lockedStaffUser.name.replace(/\s+/g, '_')}`
      : selectedStaffNames.length === 1
      ? `_${selectedStaffNames[0].replace(/\s+/g, '_')}`
      : selectedStaffNames.length > 1
      ? `_${selectedStaffNames.length}_Staf`
      : '';

    const staffNameArg = lockedStaffUser
      ? lockedStaffUser.name
      : selectedStaffNames.length === 1
      ? selectedStaffNames[0]
      : undefined;
    const staffNamesArg =
      !lockedStaffUser && selectedStaffNames.length > 0 ? selectedStaffNames : undefined;

    if (enableSectionSelection) {
      const html = generateAdminCustomReportPdf({
        sections: selectedSections,
        division: effectiveDivision,
        periodType,
        periodLabel: periodType === 'all' ? undefined : previewPeriodText,
        startDate: effectiveStart,
        endDate: effectiveEnd,
        unitFilter: lockedUnit || unitFilter,
        statusFilter,
        categoryFilter,
        staffName: staffNameArg,
        staffNames: staffNamesArg,
        taskLogs: targetLogs,
        masterTasks: latestMasterTasks,
        jobBarengList: latestJobBareng,
        weeklyScores: StorageService.getWeeklyScores(),
        peerInspections: StorageService.getPeerInspections(),
        dinasRequests: StorageService.getDinasRequests(),
        treeWorkOrders: StorageService.getTreeWorkOrders(),
        adhocTasks: latestAdhocTasks,
        users: latestUsers,
        generatedByName,
      });

      const sectionSlug =
        selectedSections.length === 1
          ? selectedSections[0]
          : selectedSections.every((s) => s === 'ringkasan_kpi' || s === 'nilai_kordinator' || s === 'sop_kriteria')
          ? 'Nilai_Kordinator'
          : 'Laporan_Admin';

      printHtmlAsPdf(html, `${sectionSlug}_${divSlug}_${filePeriod}${staffSlug}`);
      onClose();
      return;
    }

    const html = generateWorkOrderSummaryPdf(
      targetLogs,
      latestMasterTasks,
      latestJobBareng,
      latestUsers,
      {
        division: effectiveDivision,
        periodType,
        periodLabel: periodType === 'all' ? undefined : previewPeriodText,
        startDate: effectiveStart,
        endDate: effectiveEnd,
        unitFilter: lockedUnit || unitFilter,
        statusFilter,
        categoryFilter,
        staffName: staffNameArg,
        staffNames: staffNamesArg,
        adhocTasks: latestAdhocTasks,
        treeWorkOrders: StorageService.getTreeWorkOrders(),
        title,
      }
    );

    printHtmlAsPdf(html, `Rekap_WorkOrder_${divSlug}_${filePeriod}${staffSlug}`);
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full p-5 sm:p-6 my-8 animate-in fade-in zoom-in-95 duration-200 border border-slate-200 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-slate-100 sticky top-0 bg-white z-10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-800 flex items-center justify-center shadow-xs">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-900 text-sm sm:text-base">
                {enableSectionSelection
                  ? 'Pilih Isi Laporan & Unduh PDF Admin'
                  : 'Filter & Unduh PDF Work Order'}
              </h3>
              <p className="text-[11px] text-slate-500">
                {enableSectionSelection
                  ? 'Pilih bagian data (Work Order, Job Bareng, Rata-rata Nilai Kordinator, dll) lalu atur periode cetak'
                  : 'Pilih rentang periode (Harian, Mingguan, Bulanan, Semua) & filter laporan sebelum dicetak'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-400 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-xs text-slate-700">
          {/* 0. Pilih Konten / Isi Laporan PDF (Khusus Mode Admin) */}
          {enableSectionSelection && (
            <div className="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-2xl space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <label className="block text-xs font-extrabold text-indigo-950 flex items-center gap-1.5">
                  <CheckSquare className="w-4 h-4 text-indigo-700" />
                  <span>1. Pilih Data / Konten yang Ingin Dicetak di PDF:</span>
                </label>
                <span className="text-[10px] font-bold text-indigo-900 bg-indigo-100 px-2.5 py-0.5 rounded-full border border-indigo-300">
                  {selectedSections.length} Bagian Dipilih
                </span>
              </div>

              {/* Preset Paket Cepat */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] text-slate-500 font-bold mr-0.5">Paket Cepat:</span>
                <button
                  type="button"
                  onClick={() => applyPreset(['ringkasan_kpi', 'nilai_kordinator', 'sop_kriteria'], periodType === 'daily' ? 'monthly' : undefined)}
                  className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-indigo-700 hover:bg-indigo-800 text-white transition cursor-pointer shadow-2xs"
                >
                  ⭐ Rata-rata Nilai Kordinator
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset(['work_order'])}
                  className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-emerald-700 hover:bg-emerald-800 text-white transition cursor-pointer shadow-2xs"
                >
                  📝 Work Order Saja
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset(['job_bareng'], periodType === 'daily' ? 'monthly' : undefined)}
                  className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-amber-600 hover:bg-amber-700 text-white transition cursor-pointer shadow-2xs"
                >
                  🤝 Job Bareng Saja
                </button>
                <button
                  type="button"
                  onClick={() =>
                    applyPreset([
                      'ringkasan_kpi',
                      'nilai_kordinator',
                      'sop_kriteria',
                      'work_order',
                      'job_bareng',
                      'inspeksi_silang',
                      'dinas_luar',
                      'pohon_plh',
                      'pekerjaan_tambahan_plh',
                    ])
                  }
                  className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 transition cursor-pointer"
                >
                  ☑️ Semua
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedSections([])}
                  className="px-2 py-1 rounded-lg text-[10.5px] font-bold bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 transition cursor-pointer"
                >
                  Kosongkan
                </button>
              </div>

              {/* Checklist Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {availableSections.map((sec) => {
                  const isChecked = selectedSections.includes(sec.id);
                  const countVal = sectionCounts[sec.id];
                  return (
                    <label
                      key={sec.id}
                      className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition cursor-pointer ${
                        isChecked
                          ? 'bg-white border-indigo-500 ring-1 ring-indigo-500/30 shadow-2xs'
                          : 'bg-white/70 border-indigo-200/80 hover:bg-white'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSection(sec.id)}
                        className="w-4 h-4 mt-0.5 text-indigo-600 rounded-sm focus:ring-indigo-500 border-slate-300 cursor-pointer shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-extrabold text-[11px] text-slate-900">
                            {sec.icon} {sec.label}
                          </span>
                          {typeof countVal === 'number' && (
                            <span className="text-[9.5px] font-bold px-1.5 py-0.2 rounded-full bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                              {countVal}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-500 leading-snug mt-0.5">{sec.desc}</p>
                      </div>
                    </label>
                  );
                })}
              </div>

              {selectedSections.length === 0 && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-bold">
                  ⚠️ Pilih minimal 1 konten laporan di atas sebelum mengunduh PDF.
                </div>
              )}

              {showEvalPeriodHint && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-[10.5px] flex items-center justify-between gap-2 flex-wrap">
                  <span>
                    💡 Penilaian Kordinator direkap mingguan tiap hari Sabtu. Mode saat ini masih <strong>Harian</strong>.
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPeriodType('monthly')}
                      className="px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[10px] cursor-pointer"
                    >
                      Ganti ke Bulanan
                    </button>
                    <button
                      type="button"
                      onClick={() => setPeriodType('all')}
                      className="px-2 py-1 rounded-lg bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[10px] cursor-pointer"
                    >
                      Semua Waktu
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 1/2. Filter Siklus Periode */}
          <div className="p-3.5 bg-sky-50/70 border border-sky-200 rounded-2xl space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <label className="block text-xs font-extrabold text-sky-950 flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-sky-700" />
                <span>{enableSectionSelection ? '2.' : '1.'} Pilih Mode Periode Download PDF:</span>
              </label>
              <div className="inline-flex flex-wrap rounded-xl border border-sky-300 p-0.5 bg-sky-100/70 gap-0.5">
                {(
                  [
                    { id: 'daily', label: '📅 Harian' },
                    { id: 'weekly', label: '📆 Mingguan' },
                    { id: 'monthly', label: '🗓️ Bulanan' },
                    { id: 'all', label: '🌐 Semua Waktu' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPeriodType(tab.id)}
                    className={`px-2.5 py-1 text-[10.5px] font-bold rounded-lg transition cursor-pointer ${
                      periodType === tab.id
                        ? 'bg-sky-600 text-white shadow-2xs'
                        : 'text-sky-900 hover:bg-sky-200/60'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Sub-panel Harian */}
            {periodType === 'daily' && (
              <div className="space-y-2.5 bg-white p-3 rounded-xl border border-sky-200">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] text-slate-500 font-bold mr-1">Pilihan Cepat:</span>
                  <button
                    type="button"
                    onClick={() => setDailyDate(todayStr)}
                    className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border cursor-pointer ${
                      dailyDate === todayStr
                        ? 'border-sky-500 bg-sky-50 text-sky-900'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Hari Ini
                  </button>
                  <button
                    type="button"
                    onClick={() => setDailyDate(shiftDate(-1))}
                    className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border cursor-pointer ${
                      dailyDate === shiftDate(-1)
                        ? 'border-sky-500 bg-sky-50 text-sky-900'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Kemarin
                  </button>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Pilih Tanggal Harian:
                  </label>
                  <input
                    type="date"
                    value={dailyDate}
                    onChange={(e) => setDailyDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-sky-300 bg-white text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>
            )}

            {/* Sub-panel Mingguan */}
            {periodType === 'weekly' && (
              <div className="space-y-2.5 bg-white p-3 rounded-xl border border-sky-200">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] text-slate-500 font-bold mr-1">Preset Minggu:</span>
                  <button
                    type="button"
                    onClick={() => {
                      const mon = getMondayOfWeek();
                      setWeekStart(mon);
                      setWeekEnd(getSundayOfWeek(mon));
                    }}
                    className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 cursor-pointer"
                  >
                    Minggu Ini
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date();
                      d.setDate(d.getDate() - 7);
                      const lastMon = getMondayOfWeek(d);
                      setWeekStart(lastMon);
                      setWeekEnd(getSundayOfWeek(lastMon));
                    }}
                    className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
                  >
                    Minggu Lalu
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date();
                      d.setDate(d.getDate() - 14);
                      const twoWeeksMon = getMondayOfWeek(d);
                      setWeekStart(twoWeeksMon);
                      setWeekEnd(getSundayOfWeek(getMondayOfWeek()));
                    }}
                    className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
                  >
                    2 Minggu Terakhir
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Dari Tanggal (Senin):
                    </label>
                    <input
                      type="date"
                      value={weekStart}
                      onChange={(e) => setWeekStart(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-sky-300 bg-white text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Sampai Tanggal (Terakhir Hari Minggu):
                    </label>
                    <input
                      type="date"
                      value={weekEnd}
                      onChange={(e) => setWeekEnd(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-sky-300 bg-white text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>
                <div className="text-[10.5px] text-sky-900 bg-sky-50 border border-sky-200 p-2 rounded-lg font-medium">
                  📆 Siklus Mingguan: <strong>{formatJakartaDisplayDate(weekStart)}</strong> s/d{' '}
                  <strong>{formatJakartaDisplayDate(weekEnd)}</strong> (batas akhir pekerjaan mingguan di hari Minggu).
                </div>
              </div>
            )}

            {/* Sub-panel Bulanan */}
            {periodType === 'monthly' && (
              <div className="space-y-2.5 bg-white p-3 rounded-xl border border-sky-200">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] text-slate-500 font-bold mr-1">Pilihan Cepat:</span>
                  <button
                    type="button"
                    onClick={() => {
                      setStartMonth(currentMonthStr);
                      setEndMonth(currentMonthStr);
                    }}
                    className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 cursor-pointer"
                  >
                    Bulan Ini
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const prev = shiftMonth(-1);
                      setStartMonth(prev);
                      setEndMonth(prev);
                    }}
                    className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
                  >
                    Bulan Lalu
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStartMonth(shiftMonth(-2));
                      setEndMonth(currentMonthStr);
                    }}
                    className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
                  >
                    3 Bulan Terakhir
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const year = todayStr.substring(0, 4);
                      setStartMonth(`${year}-01`);
                      setEndMonth(`${year}-12`);
                    }}
                    className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
                  >
                    Tahun {todayStr.substring(0, 4)}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Dari Bulan:
                    </label>
                    <input
                      type="month"
                      value={startMonth}
                      onChange={(e) => {
                        setStartMonth(e.target.value);
                        if (endMonth < e.target.value) setEndMonth(e.target.value);
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-sky-300 bg-white text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Sampai Bulan:
                    </label>
                    <input
                      type="month"
                      value={endMonth}
                      onChange={(e) => {
                        setEndMonth(e.target.value);
                        if (startMonth > e.target.value) setStartMonth(e.target.value);
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-sky-300 bg-white text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>
                {(() => {
                  const bounds = getMonthBounds(startMonth, endMonth);
                  return (
                    <div className="text-[10.5px] text-sky-900 bg-sky-50 border border-sky-200 p-2 rounded-lg font-medium">
                      🗓️ Siklus Bulanan: <strong>{formatJakartaDisplayDate(bounds.start)}</strong> s/d{' '}
                      <strong>{formatJakartaDisplayDate(bounds.end)}</strong> (batas akhir pekerjaan bulanan di akhir bulan sebelum ganti bulan).
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Sub-panel Semua Waktu */}
            {periodType === 'all' && (
              <div className="p-3 bg-white rounded-xl border border-sky-200 text-[11px] text-slate-600">
                🌐 Dokumen PDF akan menarik seluruh riwayat laporan dari awal pencatatan di Google Sheets hingga hari ini.
              </div>
            )}
          </div>

          {/* Filter Divisi, Unit & Status */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800">
              <Filter className="w-4 h-4 text-slate-600" />
              <span>{enableSectionSelection ? '3.' : '2.'} Filter Cakupan Data Laporan:</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Divisi */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Divisi:</label>
                {lockedDivision ? (
                  <div className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-100 font-bold text-slate-700">
                    {lockedDivision}
                  </div>
                ) : (
                  <select
                    value={division}
                    onChange={(e) => {
                      setDivision(e.target.value as 'Semua' | 'OB' | 'PLH');
                      setUnitFilter('Semua');
                      setSelectedStaffNames([]);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold text-slate-800"
                  >
                    <option value="Semua">Semua Divisi (OB & PLH)</option>
                    <option value="OB">Divisi OB & OG</option>
                    <option value="PLH">Divisi PLH</option>
                  </select>
                )}
              </div>

              {/* Unit / Area */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {effectiveDivision === 'PLH' ? 'Area PLH:' : 'Unit / Gedung:'}
                </label>
                {lockedUnit ? (
                  <div className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-100 font-bold text-slate-700 truncate">
                    {lockedUnit}
                  </div>
                ) : (
                  <select
                    value={unitFilter}
                    onChange={(e) => {
                      setUnitFilter(e.target.value);
                      setSelectedStaffNames([]);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold text-slate-800"
                  >
                    <option value="Semua">Semua Unit / Area</option>
                    {unitOptions.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Status Work Order */}
              {(!enableSectionSelection || selectedSections.includes('work_order')) && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Status Work Order:
                  </label>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold text-slate-800"
                  >
                    <option value="Semua">Semua Status</option>
                    <option value="Selesai">Selesai (Tepat Waktu)</option>
                    <option value="Terlambat">Terlambat</option>
                    <option value="Tidak Dikerjakan">Tidak Dikerjakan</option>
                    <option value="Dinas Luar">Dinas Luar</option>
                  </select>
                </div>
              )}
            </div>

            {(!enableSectionSelection || selectedSections.includes('work_order')) && (
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Kategori Jadwal Work Order:
                </label>
                <select
                  value={categoryFilter}
                  onChange={(e) =>
                    setCategoryFilter(e.target.value as 'Semua' | 'Harian' | 'Mingguan' | 'Bulanan')
                  }
                  className="w-full sm:w-1/2 px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold text-slate-800"
                >
                  <option value="Semua">Semua Kategori (Harian, Mingguan & Bulanan)</option>
                  <option value="Harian">Harian Saja (Senin–Jumat)</option>
                  <option value="Mingguan">Mingguan Saja (1x / Minggu s/d Minggu)</option>
                  <option value="Bulanan">Bulanan Saja (1x / Bulan s/d Akhir Bulan)</option>
                </select>
              </div>
            )}
          </div>

          {/* Pilih Petugas (Multi-select jika Admin/Kordinator) */}
          {!lockedStaffUser && eligibleStaff.length > 0 && (
            <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-2xl space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <label className="block text-xs font-extrabold text-emerald-950 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-emerald-700" />
                  <span>
                    {enableSectionSelection ? '4.' : '3.'} Pilih Petugas Pelaksana (Opsional — Bisa Lebih dari 1):
                  </span>
                </label>
                <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full border border-emerald-300">
                  {selectedStaffNames.length === 0
                    ? `Semua Petugas (${eligibleStaff.length})`
                    : `${selectedStaffNames.length} Petugas Terpilih`}
                </span>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setSelectedStaffNames(eligibleStaff.map((s) => s.name))}
                  className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-emerald-700 text-white hover:bg-emerald-800 transition cursor-pointer"
                >
                  ✓ Pilih Semua
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedStaffNames([])}
                  className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-white text-slate-700 hover:bg-slate-100 border border-slate-200 transition cursor-pointer"
                >
                  Reset (Semua Petugas)
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1">
                {eligibleStaff.map((staff) => {
                  const isChecked = selectedStaffNames.includes(staff.name);
                  return (
                    <label
                      key={staff.id}
                      className={`flex items-center gap-2 p-2 rounded-xl border transition cursor-pointer ${
                        isChecked
                          ? 'bg-emerald-100/90 border-emerald-500 ring-1 ring-emerald-500/30'
                          : 'bg-white border-emerald-200/80 hover:bg-emerald-50/50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {
                          if (isChecked) {
                            setSelectedStaffNames(selectedStaffNames.filter((n) => n !== staff.name));
                          } else {
                            setSelectedStaffNames([...selectedStaffNames, staff.name]);
                          }
                        }}
                        className="w-4 h-4 text-emerald-600 rounded-sm focus:ring-emerald-500 border-slate-300 cursor-pointer"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-[11px] text-slate-900 truncate">{staff.name}</div>
                        <div className="text-[9.5px] text-emerald-700 font-semibold truncate">
                          {staff.division || 'OB'} • {staff.assignedArea || staff.unit}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Ringkasan Pilihan */}
          <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 text-xs space-y-1">
            {enableSectionSelection && (
              <div className="flex items-center justify-between text-slate-600">
                <span>Konten PDF:</span>
                <strong className="text-indigo-800 text-right truncate max-w-[320px]">
                  {selectedSections.length === 0
                    ? 'Belum ada dipilih'
                    : selectedSections
                        .map((s) => ADMIN_SECTION_OPTIONS.find((opt) => opt.id === s)?.label || s)
                        .join(', ')}
                </strong>
              </div>
            )}
            <div className="flex items-center justify-between text-slate-600">
              <span>Periode Cetak:</span>
              <strong className="text-sky-700 text-right">{previewPeriodText}</strong>
            </div>
            <div className="flex items-center justify-between text-slate-600">
              <span>Divisi & Unit/Area:</span>
              <strong className="text-slate-900">
                {effectiveDivision} • {lockedUnit || unitFilter}
              </strong>
            </div>
            {categoryFilter !== 'Semua' && (
              <div className="flex items-center justify-between text-slate-600">
                <span>Kategori Jadwal:</span>
                <strong className="text-indigo-700">{categoryFilter}</strong>
              </div>
            )}
            <div className="flex items-center justify-between text-slate-600">
              <span>Petugas:</span>
              <strong className="text-emerald-700 truncate max-w-[260px]">
                {lockedStaffUser
                  ? lockedStaffUser.name
                  : selectedStaffNames.length === 0
                  ? 'Semua Petugas Sesuai Filter'
                  : selectedStaffNames.join(', ')}
              </strong>
            </div>
          </div>
        </div>

        {/* Footer Buttons */}
        <div className="pt-4 mt-4 border-t border-slate-100 flex items-center justify-end gap-2 sticky bottom-0 bg-white z-10">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={isGenerating || (enableSectionSelection && selectedSections.length === 0)}
            onClick={handleDownload}
            className="px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white cursor-pointer shadow-sm flex items-center gap-2"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Menarik Riwayat Lengkap...</span>
              </>
            ) : (
              <>
                <Printer className="w-4 h-4" />
                <span>🖨️ Unduh & Cetak PDF</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
