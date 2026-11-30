import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  Star,
  Users,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Eye,
  Send,
  Building2,
  Calendar,
  Layers,
  Award,
  Filter,
  Search,
  Check,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Sparkles,
  Plus,
  Clock,
  MapPin,
  X,
  ExternalLink,
  Camera,
  ArrowUpRight,
  TreePine,
  Zap,
  Printer,
} from 'lucide-react';
import {
  User,
  MasterTask,
  TaskLog,
  JobBareng,
  DinasRequest,
  PeerInspection,
  WeeklyScore,
  UnitType,
  EVALUATION_CATEGORIES,
  PLH_EVALUATION_CATEGORIES,
  PLH_AREAS,
} from '../types';
import { UserTaskView } from './UserTaskView';
import { JobBarengCard } from './JobBarengCard';
import { MasjidRollingCard } from './MasjidRollingCard';
import { TreeWorkOrderView } from './TreeWorkOrderView';
import { InitiativeDiagramSection } from './InitiativeDiagramSection';
import { WorkOrderPdfFilterModal } from './WorkOrderPdfFilterModal';
import { getJakartaDateString, isSameDay, normalizeDateString, isJobBarengExpired } from '../utils/dateHelper';
import { formatGoogleDriveImageUrl, getGoogleDriveViewLink, getGoogleDriveThumbnailFallback } from '../utils/driveHelper';
import {
  getSaturdayOptionsList,
  formatSaturdayDate,
  getCurrentWeekSaturday,
  toISODateString,
} from '../utils/saturdayHelper';
import { isPlhUser, SEED_PLH_USERS } from '../services/storage';

interface KordinatorViewProps {
  activeUser: User;
  allUsers: User[];
  masterTasks: MasterTask[];
  taskLogs: TaskLog[];
  jobBarengList: JobBareng[];
  dinasRequests: DinasRequest[];
  peerInspections: PeerInspection[];
  weeklyScores: WeeklyScore[];
  onStartTask: (task: MasterTask, isLate: boolean) => void;
  onJoinJobBareng: (jobId: string) => void;
  onCompleteJobBareng: (job: JobBareng) => void;
  onCreateJobBareng?: (job: JobBareng) => void;
  onOpenDinasModal: () => void;
  onOpenPeerInspectionModal: () => void;
  onSubmitWeeklyScore: (score: WeeklyScore) => void;
  onVerifyTaskLog: (logId: string, score: number, notes: string) => void;
  onRefreshFromStorage?: () => void;
}

export const KordinatorView: React.FC<KordinatorViewProps> = ({
  activeUser,
  allUsers,
  masterTasks,
  taskLogs,
  jobBarengList,
  dinasRequests,
  peerInspections,
  weeklyScores,
  onStartTask,
  onJoinJobBareng,
  onCompleteJobBareng,
  onCreateJobBareng,
  onOpenDinasModal,
  onOpenPeerInspectionModal,
  onSubmitWeeklyScore,
  onVerifyTaskLog,
  onRefreshFromStorage,
}) => {
  const [activeKordTab, setActiveKordTab] = useState<
    'my_tasks' | 'job_bareng' | 'inspect_all' | 'weekly_rating' | 'monitoring' | 'plh_pohon' | 'inisiatif'
  >('monitoring');

  // Job Bareng & Insidental Modal State for Coordinator
  const [isCreatingJob, setIsCreatingJob] = useState<boolean>(false);
  const [jbTaskType, setJbTaskType] = useState<'job_bareng' | 'insidental'>('job_bareng');
  const [jbIncidentCategory, setJbIncidentCategory] = useState<string>('');
  const [jbTitle, setJbTitle] = useState<string>('');
  const [jbDescription, setJbDescription] = useState<string>('');
  const [jbUnit, setJbUnit] = useState<UnitType>('Semua Unit');

  const kordDivision = activeUser.division || 'OB';
  const isPLHKordinator = kordDivision === 'PLH' || activeUser.role === 'admin';

  // Guard: Jika Kordinator OB sebelumnya membuka tab plh_pohon, kembalikan ke tab monitoring
  useEffect(() => {
    if (!isPLHKordinator && activeKordTab === 'plh_pohon') {
      setActiveKordTab('monitoring');
    }
  }, [isPLHKordinator, activeKordTab]);

  const [jbArea, setJbArea] = useState<string>(() => (kordDivision === 'PLH' ? 'Area Pos 1' : 'Area Sekolah'));
  const [jbTime, setJbTime] = useState<string>('13:00 - 15:30 WIB');
  const [jbAssignmentType, setJbAssignmentType] = useState<'all' | 'specific'>('all');
  const [jbSelectedUserIds, setJbSelectedUserIds] = useState<string[]>([]);

  // Multi-unit or Area filter for Coordinator inspection
  const [selectedUnitFilter, setSelectedUnitFilter] = useState<string>(
    kordDivision === 'PLH' ? 'Semua Area' : 'Semua Unit'
  );

  // Strict division-scoped staff (Kordinator PLH dapat menilai seluruh 5 staf area PLH)
  const divisionStaff = React.useMemo(() => {
    if (kordDivision === 'PLH') {
      const isKhoirunisa = (u: User) => {
        const name = (u.name || '').toLowerCase();
        const username = (u.username || '').toLowerCase();
        return name.includes('khoirunisa') || name.includes('khoirunnisa') || username.includes('khoirunisa') || username.includes('khoirunnisa');
      };

      const plhStaff = allUsers.filter(
        (u) =>
          u.division !== 'OB' &&
          !isKhoirunisa(u) &&
          (u.division === 'PLH' || isPlhUser(u)) &&
          u.role === 'user' &&
          u.status !== 'Nonaktif'
      );
      if (plhStaff.length > 0) return plhStaff;
      return SEED_PLH_USERS.filter((u) => u.role === 'user');
    }
    return allUsers.filter(
      (u) => u.role === 'user' && u.status === 'Aktif' && (u.division || 'OB') === 'OB'
    );
  }, [allUsers, kordDivision]);

  const [selectedStaffId, setSelectedStaffId] = useState<string>(
    divisionStaff[0]?.id || ''
  );

  // Criteria: 4 PLH criteria for PLH Coordinator vs 15 Categories for OB
  const activeEvaluationCategories: readonly string[] =
    kordDivision === 'PLH' ? PLH_EVALUATION_CATEGORIES : EVALUATION_CATEGORIES;

  // Initial scores based on active division criteria
  const initialScores: Record<string, number> = activeEvaluationCategories.reduce(
    (acc, cat) => {
      acc[cat] = 4;
      return acc;
    },
    {} as Record<string, number>
  );

  const [categoryScores, setCategoryScores] = useState<Record<string, number>>(initialScores);
  const [categoryNotes, setCategoryNotes] = useState<Record<string, string>>({});
  const [scoreNotes, setScoreNotes] = useState<string>('');
  
  // Saturday evaluation options list
  const saturdayOptions = getSaturdayOptionsList(12, 2);
  const defaultSaturday = saturdayOptions.find((o) => o.isCurrentWeek)?.isoDate || toISODateString(getCurrentWeekSaturday());
  const [selectedSaturdayDate, setSelectedSaturdayDate] = useState<string>(defaultSaturday);
  
  const [scoreSuccessMsg, setScoreSuccessMsg] = useState<string | null>(null);
  const [expandedScoreId, setExpandedScoreId] = useState<string | null>(null);

  // Selected Photo Preview
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [showWoPdfModal, setShowWoPdfModal] = useState<boolean>(false);
  const [woPdfInitialUnit, setWoPdfInitialUnit] = useState<string>('Semua');
  const [visibleLogsCount, setVisibleLogsCount] = useState<number>(30);
  const [visibleScoresCount, setVisibleScoresCount] = useState<number>(20);
  const [visibleInspectionsCount, setVisibleInspectionsCount] = useState<number>(20);

  // Filter staff by unit/area within this coordinator's division
  const filteredStaff = useMemo(
    () =>
      selectedUnitFilter === 'Semua Unit' || selectedUnitFilter === 'Semua Area'
        ? divisionStaff
        : divisionStaff.filter(
            (u) =>
              u.unit === selectedUnitFilter ||
              u.assignedArea === selectedUnitFilter
          ),
    [divisionStaff, selectedUnitFilter]
  );

  // Filter logs strictly by this coordinator's division
  const today = getJakartaDateString();
  const divisionLogs = useMemo(
    () => taskLogs.filter((l) => (l.division || 'OB') === kordDivision),
    [taskLogs, kordDivision]
  );
  const todayLogs = useMemo(
    () => divisionLogs.filter((l) => isSameDay(l.date, today) || (l.timestamp && isSameDay(l.timestamp, today))),
    [divisionLogs, today]
  );

  const filteredLogs = useMemo(
    () =>
      selectedUnitFilter === 'Semua Unit' || selectedUnitFilter === 'Semua Area'
        ? todayLogs
        : todayLogs.filter(
            (l) =>
              l.unit === selectedUnitFilter ||
              l.area === selectedUnitFilter ||
              (l as any).assignedArea === selectedUnitFilter
          ),
    [todayLogs, selectedUnitFilter]
  );

  // Scoped Job Bareng for this coordinator's division
  const divisionJobBareng = useMemo(
    () => jobBarengList.filter((j) => (j.division || 'OB') === kordDivision),
    [jobBarengList, kordDivision]
  );

  // Scoped Weekly Scores for this coordinator's division
  const divisionWeeklyScores = useMemo(
    () => weeklyScores.filter((w) => (w.division || 'OB') === kordDivision),
    [weeklyScores, kordDivision]
  );

  // Scoped Peer Inspections for this coordinator's division
  const divisionPeerInspections = useMemo(
    () => peerInspections.filter((p) => (p.division || 'OB') === kordDivision),
    [peerInspections, kordDivision]
  );

  // Calculate current average score (1 - 4)
  const currentAverageScore = useMemo(() => {
    const categoryValues: number[] = Object.values(categoryScores);
    return categoryValues.length > 0
      ? Number(
          (
            categoryValues.reduce((a: number, b: number) => a + b, 0) / categoryValues.length
          ).toFixed(2)
        )
      : 4;
  }, [categoryScores]);

  const handleCategoryScoreChange = (category: string, value: number) => {
    setCategoryScores((prev) => ({
      ...prev,
      [category]: value,
    }));
  };

  const handleSetAllCategories = (scoreVal: number) => {
    const updated: Record<string, number> = {};
    activeEvaluationCategories.forEach((cat) => {
      updated[cat] = scoreVal;
    });
    setCategoryScores(updated);
  };

  const matchedExistingScore = useMemo(
    () =>
      divisionWeeklyScores.find(
        (w) =>
          w.userId === selectedStaffId &&
          ((w.saturdayDate && w.saturdayDate === selectedSaturdayDate) ||
            (w.dateRange && w.dateRange.includes(selectedSaturdayDate)))
      ),
    [divisionWeeklyScores, selectedStaffId, selectedSaturdayDate]
  );

  const handleScoreSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetStaff = allUsers.find((u) => u.id === selectedStaffId);
    if (!targetStaff) return;

    const matchedOption = saturdayOptions.find((o) => o.isoDate === selectedSaturdayDate);
    const dateFormatted = matchedOption?.formattedFull || formatSaturdayDate(selectedSaturdayDate);
    const targetDate = new Date(selectedSaturdayDate);
    const evalYear = isNaN(targetDate.getFullYear()) ? new Date().getFullYear() : targetDate.getFullYear();

    const hasKuScore = matchedExistingScore?.kepalaUnitScore !== undefined && matchedExistingScore.kepalaUnitScore > 0;
    const finalAccumulated = hasKuScore
      ? Number(((currentAverageScore + matchedExistingScore!.kepalaUnitScore!) / 2).toFixed(2))
      : currentAverageScore;

    const newWeeklyScore: WeeklyScore = {
      id: matchedExistingScore?.id || `ws-${Date.now()}`,
      saturdayDate: selectedSaturdayDate,
      dateRange: dateFormatted,
      weekNumber: Math.ceil(targetDate.getDate() / 7) || 1,
      year: evalYear,
      userId: targetStaff.id,
      userName: targetStaff.name,
      unit: targetStaff.unit,
      division: kordDivision,
      evaluationType: kordDivision === 'PLH' ? 'PLH_4' : 'OB_15',
      evaluatorRole: hasKuScore ? 'gabungan' : 'kordinator',
      kordinatorId: activeUser.id,
      kordinatorName: activeUser.name,
      kordinatorScore: currentAverageScore,
      kordinatorNotes: scoreNotes.trim(),
      kepalaUnitScore: matchedExistingScore?.kepalaUnitScore,
      kepalaUnitName: matchedExistingScore?.kepalaUnitName,
      kepalaUnitNotes: matchedExistingScore?.kepalaUnitNotes,
      kepalaUnitCategoryScores: matchedExistingScore?.kepalaUnitCategoryScores,
      accumulatedScore: finalAccumulated,
      score: finalAccumulated,
      categoryScores: { ...categoryScores },
      categoryNotes: { ...categoryNotes },
      notes:
        scoreNotes.trim() ||
        (kordDivision === 'PLH'
          ? `Evaluasi 4 kriteria kinerja PLH per ${dateFormatted} (Rata-rata: ${currentAverageScore}/4).`
          : `Evaluasi kebersihan standar Lazuardi GCS per ${dateFormatted} (Rata-rata: ${currentAverageScore}/4).`),
      timestamp: new Date().toISOString(),
    };

    onSubmitWeeklyScore(newWeeklyScore);
    setScoreSuccessMsg(
      `Berhasil menyimpan penilaian ${
        kordDivision === 'PLH' ? '4 Kriteria PLH' : '15 Kategori OB'
      } untuk ${targetStaff.name} pada ${dateFormatted}!`
    );
    setScoreNotes('');
    setTimeout(() => setScoreSuccessMsg(null), 3500);
  };

  // Handle Create Job Bareng or Insidental by Coordinator (STRICTLY RESTRICTED TO COORDINATOR'S DIVISION)
  const handleSaveJobBareng = (e: React.FormEvent) => {
    e.preventDefault();
    if (!jbTitle.trim()) return;

    const assignedStaffUsers = divisionStaff.filter((u) => jbSelectedUserIds.includes(u.id));

    const newJob: JobBareng = {
      id: `jb-${Date.now()}`,
      title: jbTitle.trim(),
      description:
        jbDescription.trim() ||
        (jbTaskType === 'insidental'
          ? 'Penanganan insidental tanggap darurat lingkungan hidup.'
          : 'Pekerjaan bersama tim Facility Management.'),
      taskType: jbTaskType,
      incidentCategory:
        jbTaskType === 'insidental'
          ? jbIncidentCategory || (kordDivision === 'PLH' ? 'Pohon Tumbang & Dahan Patah' : 'Insidental Kebersihan')
          : undefined,
      division: kordDivision, // STRICTLY RESTRICTED TO COORDINATOR'S DIVISION!
      date: today,
      timeTarget: jbTime,
      targetUnit: jbUnit,
      targetArea: jbArea,
      createdBy: activeUser.id,
      createdByName: `${activeUser.name} (${kordDivision === 'PLH' ? 'Kord PLH' : 'Kord OB'})`,
      status: 'Aktif',
      assignmentType: jbAssignmentType,
      assignedUserIds: jbAssignmentType === 'specific' ? jbSelectedUserIds : undefined,
      assignedUserNames: jbAssignmentType === 'specific' ? assignedStaffUsers.map((u) => u.name) : undefined,
      participantIds: [],
      completedUserIds: [],
      createdAt: new Date().toISOString(),
    };

    if (onCreateJobBareng) {
      onCreateJobBareng(newJob);
    }
    setIsCreatingJob(false);
    setJbTitle('');
    setJbDescription('');
    setJbIncidentCategory('');
    setJbTaskType('job_bareng');
    setJbAssignmentType('all');
    setJbSelectedUserIds([]);
  };

  const getScoreBadgeColor = (score: number) => {
    if (score >= 3.5) return 'bg-emerald-100 text-emerald-800 border-emerald-300';
    if (score >= 2.5) return 'bg-sky-100 text-sky-800 border-sky-300';
    if (score >= 2.0) return 'bg-amber-100 text-amber-800 border-amber-300';
    return 'bg-rose-100 text-rose-800 border-rose-300';
  };

  const getScoreDescription = (score: number) => {
    if (score === 4) return 'Sangat Bersih & Kinclong';
    if (score === 3) return 'Bersih Sesuai Standar Kebersihan';
    if (score === 2) return 'Cukup (Perlu Ditingkatkan)';
    return 'Kurang (Perlu Perbaikan Segera)';
  };

  return (
    <div className="space-y-4 pb-20">
      {/* Coordinator Division Badge Banner */}
      <div
        className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 shadow-xs ${
          kordDivision === 'PLH'
            ? 'bg-gradient-to-r from-emerald-50 via-teal-50/70 to-white border-emerald-200/90 text-emerald-950'
            : 'bg-gradient-to-r from-sky-50 via-slate-50/70 to-white border-sky-200/90 text-slate-900'
        }`}
      >
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg shadow-2xs border ${
              kordDivision === 'PLH'
                ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                : 'bg-sky-100 text-sky-800 border-sky-300'
            }`}
          >
            {kordDivision === 'PLH' ? '🌿' : '🧹'}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-black text-xs uppercase tracking-wider">
                {kordDivision === 'PLH'
                  ? 'Kordinator Divisi PLH (Pekerja Lingkungan Hidup)'
                  : 'Kordinator Divisi OB (Office Boy/Girl)'}
              </span>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                  kordDivision === 'PLH'
                    ? 'bg-emerald-200/70 text-emerald-900 border-emerald-300'
                    : 'bg-sky-200/70 text-sky-900 border-sky-300'
                }`}
              >
                Khusus Tim {kordDivision}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 mt-0.5">
              {kordDivision === 'PLH'
                ? 'Area Tanggung Jawab: Kebersihan Taman, Halaman Luar, Drainase & Pemilahan Sampah'
                : 'Area Tanggung Jawab: Kebersihan Ruang Kelas, Koridor, Toilet & Fasilitas Gedung Unit'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setWoPdfInitialUnit('Semua');
              setShowWoPdfModal(true);
            }}
            className={`px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs ${
              kordDivision === 'PLH'
                ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                : 'bg-sky-700 hover:bg-sky-800 text-white'
            }`}
            title={`Pilih filter Harian, Mingguan, atau Bulanan untuk PDF Work Order Divisi ${kordDivision}`}
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Unduh PDF Work Order ({kordDivision})</span>
          </button>

          <div className="hidden sm:flex items-center gap-2">
            <span className="text-[11px] text-slate-500 font-medium">Anggota Terdaftar:</span>
            <span
              className={`px-2.5 py-1 rounded-lg text-xs font-black border ${
                kordDivision === 'PLH'
                  ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                  : 'bg-sky-100 text-sky-900 border-sky-300'
              }`}
            >
              {divisionStaff.length} Petugas
            </span>
          </div>
        </div>
      </div>

      {/* Coordinator Top Navigation Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 p-1 bg-slate-100/90 rounded-xl text-xs font-semibold border border-slate-200/60">
        <button
          onClick={() => setActiveKordTab('monitoring')}
          className={`py-2 px-3 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
            activeKordTab === 'monitoring'
              ? 'bg-slate-900 text-white shadow-xs font-bold'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>{kordDivision === 'PLH' ? 'AssignedArea PLH' : 'Live Monitoring Tim'}</span>
        </button>

        <button
          onClick={() => setActiveKordTab('job_bareng')}
          className={`py-2 px-3 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
            activeKordTab === 'job_bareng'
              ? 'bg-slate-900 text-white shadow-xs font-bold'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          <span>Job Bareng</span>
        </button>

        <button
          onClick={() => setActiveKordTab('weekly_rating')}
          className={`py-2 px-3 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
            activeKordTab === 'weekly_rating'
              ? 'bg-slate-900 text-white shadow-xs font-bold'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
          }`}
        >
          <Award className="w-3.5 h-3.5" />
          <span>Penilaian Mingguan</span>
        </button>

        <button
          onClick={() => setActiveKordTab('inspect_all')}
          className={`py-2 px-3 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
            activeKordTab === 'inspect_all'
              ? 'bg-slate-900 text-white shadow-xs font-bold'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Inspeksi Semua Unit</span>
        </button>

        <button
          onClick={() => setActiveKordTab('my_tasks')}
          className={`py-2 px-3 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
            activeKordTab === 'my_tasks'
              ? 'bg-slate-900 text-white shadow-xs font-bold'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Tugas Harian Saya</span>
        </button>

        {isPLHKordinator && (
          <button
            onClick={() => setActiveKordTab('plh_pohon')}
            className={`py-2 px-3 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              activeKordTab === 'plh_pohon'
                ? 'bg-emerald-700 text-white shadow-xs font-bold'
                : 'text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50'
            }`}
          >
            <TreePine className="w-3.5 h-3.5" />
            <span>Pohon & Masjid</span>
          </button>
        )}

        <button
          onClick={() => setActiveKordTab('inisiatif')}
          className={`py-2 px-3 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
            activeKordTab === 'inisiatif'
              ? 'bg-emerald-700 text-white shadow-xs font-bold'
              : 'text-emerald-800 hover:text-emerald-950 hover:bg-emerald-50'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          <span>Diagram Inisiatif</span>
        </button>
      </div>

      {/* TAB 1: LIVE MONITORING TIM / ASSIGNED AREA PLH */}
      {activeKordTab === 'monitoring' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          {/* Unit / Area Filter Selector */}
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                  kordDivision === 'PLH'
                    ? 'bg-emerald-50 border-emerald-100 text-emerald-700'
                    : 'bg-sky-50 border-sky-100 text-sky-700'
                }`}
              >
                {kordDivision === 'PLH' ? (
                  <TreePine className="w-5 h-5" />
                ) : (
                  <Building2 className="w-5 h-5" />
                )}
              </div>
              <div>
                <h3 className="font-bold text-sm text-slate-900 tracking-tight">
                  {kordDivision === 'PLH' ? 'AssignedArea PLH' : 'Monitoring Pekerjaan Hari Ini'}
                </h3>
                <p className="text-xs text-slate-500">
                  {filteredLogs.length} Aktivitas {kordDivision === 'PLH' ? 'area' : 'unit'} tercatat hari ini ({today})
                </p>
              </div>
            </div>

            {/* Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto text-xs">
              {(
                kordDivision === 'PLH'
                  ? (['Semua Area', ...PLH_AREAS] as const)
                  : ([
                      'Semua Unit',
                      'TK',
                      'SD',
                      'SMP',
                      'Pelangi Direktorat',
                      'Ar Razi',
                      'Khaldun',
                    ] as const)
              ).map((u) => (
                <button
                  key={u}
                  onClick={() => setSelectedUnitFilter(u)}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap text-[11px] ${
                    selectedUnitFilter === u
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                  }`}
                >
                  {u}
                </button>
              ))}

              <button
                type="button"
                onClick={() => {
                  const unitVal =
                    selectedUnitFilter === 'Semua Unit' || selectedUnitFilter === 'Semua Area'
                      ? 'Semua'
                      : selectedUnitFilter;
                  setWoPdfInitialUnit(unitVal);
                  setShowWoPdfModal(true);
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold transition-all cursor-pointer whitespace-nowrap text-[11px] flex items-center gap-1 shadow-2xs shrink-0"
                title={`Pilih filter Harian, Mingguan, atau Bulanan untuk PDF Work Order (${selectedUnitFilter})`}
              >
                <Printer className="w-3.5 h-3.5 text-emerald-400" />
                <span>📄 Cetak PDF ({selectedUnitFilter})</span>
              </button>
            </div>
          </div>

          {/* Logs Stream */}
          <div className="space-y-2.5">
            {filteredLogs.length > 0 ? (
              filteredLogs.slice(0, visibleLogsCount).map((log) => (
                <div
                  key={log.id}
                  className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs space-y-2.5 text-xs hover:border-slate-300 transition-all"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-slate-900">{log.userName}</span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold text-[10px] border border-slate-200/60">
                          {kordDivision === 'PLH'
                            ? (log.area || (log as any).assignedArea || 'Area PLH')
                            : `Unit ${log.unit}`}
                        </span>
                        {log.isLate || log.status === 'Terlambat' ? (
                          Boolean(log.lateReason && log.lateReason.trim().length > 0) ? (
                            <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1 shadow-2xs">
                              <Check className="w-3 h-3 text-emerald-700" /> Telat (Sudah Lapor)
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-rose-100 text-rose-800 border border-rose-300 flex items-center gap-1 shadow-2xs">
                              <AlertTriangle className="w-3 h-3 text-rose-600" /> Telat (Belum Lapor)
                            </span>
                          )
                        ) : log.status === 'Selesai' ? (
                          <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-emerald-50 text-emerald-800 border border-emerald-200">
                            Selesai
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-sky-50 text-sky-800 border border-sky-200">
                            {log.status}
                          </span>
                        )}
                      </div>
                      <h4 className="font-semibold text-slate-800 mt-1">{log.taskTitle}</h4>
                    </div>

                    {/* Time */}
                    <span className="text-[11px] text-slate-400 font-mono">
                      {new Date(log.timestamp).toLocaleTimeString('id-ID', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      WIB
                    </span>
                  </div>

                  {log.notes && (
                    <p className="text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-200/60 italic">
                      Catatan Staff: "{log.notes}"
                    </p>
                  )}

                  {log.lateReason && (
                    <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                      <strong className="font-semibold">Alasan Keterlambatan:</strong> {log.lateReason}
                    </div>
                  )}

                  {/* Photo & Actions */}
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                    <div>
                      {log.photoUrl ? (
                        <button
                          onClick={() => setPhotoPreview(log.photoUrl!)}
                          className="flex items-center gap-1.5 text-sky-700 hover:text-sky-800 font-semibold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Pratinjau Foto Watermark Live</span>
                        </button>
                      ) : (
                        <span className="text-slate-400">Tidak ada foto</span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {log.verifiedByKordinator ? (
                        <span className="text-emerald-700 font-bold flex items-center gap-1 text-[11px]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Terverifikasi Kordinator</span>
                        </span>
                      ) : (
                        <button
                          onClick={() =>
                            onVerifyTaskLog(
                              log.id,
                              4,
                              'Pekerjaan terverifikasi rapi dan sesuai Standar Kebersihan Lazuardi.'
                            )
                          }
                          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition cursor-pointer shadow-xs"
                        >
                          ✓ Verifikasi Standar Kebersihan
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div className="p-8 text-center bg-white border border-slate-200/80 rounded-2xl text-slate-400 text-xs">
                Belum ada pekerjaan yang disubmit untuk filter unit ini hari ini.
              </div>
            )}
            {filteredLogs.length > visibleLogsCount && (
              <button
                type="button"
                onClick={() => setVisibleLogsCount((c) => c + 30)}
                className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition cursor-pointer"
              >
                Tampilkan Lebih Banyak ({filteredLogs.length - visibleLogsCount} log lagi)
              </button>
            )}
          </div>
        </div>
      )}

      {/* TAB 1.5: JOB BARENG / TUGAS INSIDENTAL */}
      {activeKordTab === 'job_bareng' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          {/* Header & Create Action Banner */}
          <div className="bg-slate-900 text-white border border-slate-800 rounded-2xl p-4 sm:p-6 shadow-md flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/30 text-amber-400 text-[10px] font-black uppercase tracking-wider flex items-center gap-1">
                  <Sparkles className="w-3 h-3" /> Akses Instruksi & Partisipasi Kordinator
                </span>
              </div>
              <h3 className="font-bold text-base sm:text-lg text-white tracking-tight">
                Manajemen & Partisipasi Job Bareng
              </h3>
              <p className="text-xs text-slate-300 max-w-xl leading-relaxed">
                Sebagai Kordinator, Anda dapat membuat dan menginstruksikan tugas Job Bareng / Insidental untuk tim, sekaligus ikut serta bergabung dan mengerjakan tugas tersebut.
              </p>
            </div>

            <button
              onClick={() => {
                setJbTitle('');
                setJbDescription('');
                setJbUnit('Semua Unit');
                setJbArea('Area Sekolah');
                setJbTime('13:00 - 15:30 WIB');
                setJbAssignmentType('all');
                setJbSelectedUserIds([]);
                setIsCreatingJob(true);
              }}
              className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-md transition-all flex items-center gap-2 cursor-pointer active:scale-98"
            >
              <Plus className="w-4 h-4" />
              <span>+ Instruksikan Job Bareng Baru</span>
            </button>
          </div>

          {/* Active Job Bareng Cards Stream */}
          <div className="space-y-3">
            {(() => {
              const activeJobsToday = divisionJobBareng.filter((j) => {
                if (j.status === 'Dibatalkan') return false;
                if (isJobBarengExpired(j)) return false;
                const jDate = normalizeDateString(j.date) || normalizeDateString(j.createdAt) || today;
                return jDate === today;
              });

              return (
                <>
                  <div className="flex items-center justify-between px-1">
                    <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-amber-600" />
                      <span>Daftar Job Bareng Tim {kordDivision === 'PLH' ? 'PLH' : 'OB'} Hari Ini ({activeJobsToday.length})</span>
                    </h4>
                    <span className="text-xs text-slate-500">
                      Otomatis diperbarui per hari ({today})
                    </span>
                  </div>

                  {activeJobsToday.length > 0 ? (
                    activeJobsToday.map((job) => (
                      <JobBarengCard
                        key={job.id}
                        job={job}
                        activeUser={activeUser}
                        onJoinJob={onJoinJobBareng}
                        onCompleteJob={onCompleteJobBareng}
                      />
                    ))
                  ) : (
                    <div className="p-8 text-center bg-white border border-slate-200/80 rounded-2xl text-slate-400 text-xs space-y-2">
                      <Sparkles className="w-8 h-8 text-slate-300 mx-auto" />
                      <p className="font-medium text-slate-600">Belum ada tugas Job Bareng aktif untuk tim {kordDivision === 'PLH' ? 'PLH' : 'OB'} hari ini ({today}).</p>
                      <p className="text-[11px] text-slate-400">
                        Tugas Job Bareng hari sebelumnya otomatis diarsipkan agar tidak menumpuk. Gunakan tombol <strong>"+ Instruksikan Job Bareng Baru"</strong> jika ada pekerjaan insidental baru hari ini.
                      </p>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* CREATE JOB BARENG / INSIDENTAL MODAL (KORDINATOR) */}
      {isCreatingJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white border border-slate-200/80 rounded-2xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden shadow-2xl space-y-0 text-xs">
            <div className="flex justify-between items-center px-5 py-4 bg-slate-900 border-b border-slate-800 text-white shrink-0">
              <div className="flex items-center gap-2.5">
                <div className={`p-1.5 rounded-lg ${kordDivision === 'PLH' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>
                  {jbTaskType === 'insidental' ? <Zap className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
                </div>
                <div>
                  <h3 className="font-bold text-sm text-white">
                    Instruksikan Tugas {jbTaskType === 'insidental' ? 'Insidental Darurat' : 'Job Bareng Tim'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Divisi: <span className="font-bold text-emerald-400">{kordDivision}</span> • Khusus Tim Internal Kordinator
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsCreatingJob(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveJobBareng} className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* Partisi Jenis Tugas: Job Bareng vs Insidental */}
              <div>
                <label className="block font-bold text-slate-800 mb-1.5">
                  Pilih Kategori Tugas (Partisi):
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setJbTaskType('job_bareng');
                      if (jbTitle.includes('Pohon Tumbang') || jbTitle.includes('Dahan Patah') || jbTitle.includes('Saluran')) {
                        setJbTitle('');
                      }
                    }}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer flex flex-col gap-0.5 ${
                      jbTaskType === 'job_bareng'
                        ? 'bg-amber-50 border-amber-400 text-amber-950 ring-2 ring-amber-400/30 shadow-xs'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-xs">
                      <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                      <span>Job Bareng</span>
                    </div>
                    <span className="text-[10px] text-slate-500">
                      Kerja bakti bersama terjadwal / pembersihan serentak tim {kordDivision}.
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setJbTaskType('insidental');
                      if (!jbIncidentCategory) {
                        setJbIncidentCategory(kordDivision === 'PLH' ? 'Pohon Tumbang' : 'Pembersihan Pasca Hujan');
                      }
                    }}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer flex flex-col gap-0.5 ${
                      jbTaskType === 'insidental'
                        ? 'bg-rose-50 border-rose-400 text-rose-950 ring-2 ring-rose-400/30 shadow-xs'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-xs text-rose-700">
                      <Zap className="w-3.5 h-3.5" />
                      <span>Tugas Insidental</span>
                    </div>
                    <span className="text-[10px] text-slate-500">
                      Keadaan mendesak/darurat (pohon tumbang, dahan patah, bocor, dll).
                    </span>
                  </button>
                </div>
              </div>

              {/* Insidental Quick Categories */}
              {jbTaskType === 'insidental' && (
                <div className="p-3 bg-rose-50/70 border border-rose-200 rounded-xl space-y-2 animate-in fade-in">
                  <label className="block font-bold text-rose-900 text-xs">
                    Kategori Kejadian Insidental {kordDivision === 'PLH' ? 'Lingkungan Hidup' : 'Kebersihan'}:
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {(kordDivision === 'PLH'
                      ? [
                          'Pohon Tumbang',
                          'Dahan Patah',
                          'Saluran Tersumbat',
                          'Tanaman Roboh / Badai',
                          'Sampah Luar Berserakan',
                          'Kerusakan Area Taman',
                        ]
                      : [
                          'Tumpahan / Genangan Air',
                          'Pembersihan Pasca Acara',
                          'Kaca Gedung Kotor / Pecah',
                          'Kloset / Saluran Mampet',
                          'Insidental Khusus Unit',
                        ]
                    ).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setJbIncidentCategory(cat);
                          if (!jbTitle || jbTitle.startsWith('Penanganan Insidental') || jbTitle.startsWith('Pohon') || jbTitle.startsWith('Dahan') || jbTitle.startsWith('Saluran')) {
                            setJbTitle(`Penanganan Insidental: ${cat} di ${jbArea}`);
                          }
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer border ${
                          jbIncidentCategory === cat
                            ? 'bg-rose-600 text-white border-rose-700 shadow-xs'
                            : 'bg-white text-rose-800 border-rose-200 hover:bg-rose-100'
                        }`}
                      >
                        {cat === 'Pohon Tumbang' && '🌲 '}
                        {cat === 'Dahan Patah' && '🌿 '}
                        {cat === 'Saluran Tersumbat' && '🌊 '}
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Judul {jbTaskType === 'insidental' ? 'Insidental' : 'Job Bareng'}:
                </label>
                <input
                  type="text"
                  required
                  placeholder={
                    jbTaskType === 'insidental'
                      ? 'Contoh: Pemotongan & Evakuasi Pohon Tumbang di Area Pos 1'
                      : 'Contoh: Pembersihan Serentak & Perapihan Taman'
                  }
                  value={jbTitle}
                  onChange={(e) => setJbTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500 font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Deskripsi / Arahan Singkat:</label>
                <textarea
                  rows={2}
                  placeholder={
                    jbTaskType === 'insidental'
                      ? 'Arahan keselamatan, perkakas yang disiapkan (chainsaw/gergaji, tali, karung), dan batas pengerjaan...'
                      : 'Arahan pembagian tugas, area prioritas, dan perlengkapan...'
                  }
                  value={jbDescription}
                  onChange={(e) => setJbDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500 font-medium"
                />
              </div>

              {/* Area & Unit Selector */}
              {kordDivision === 'PLH' ? (
                <div className="space-y-2 p-3 bg-emerald-50/60 border border-emerald-200 rounded-xl">
                  <div className="flex items-center justify-between">
                    <label className="block font-bold text-emerald-950 text-xs">
                      5 Area Spesifik Tugas Luar Ruang PLH:
                    </label>
                    <span className="text-[10px] text-emerald-700 font-semibold">Bukan TK/SD/SMP</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {PLH_AREAS.map((areaName) => (
                      <button
                        key={areaName}
                        type="button"
                        onClick={() => {
                          setJbArea(areaName);
                          if (jbTitle.includes('di Area') || jbTitle.startsWith('Penanganan Insidental')) {
                            setJbTitle(jbTitle.replace(/di Area.*$/, `di ${areaName}`));
                          }
                        }}
                        className={`p-2 rounded-lg font-bold text-left transition text-[11px] border cursor-pointer ${
                          jbArea === areaName
                            ? 'bg-emerald-700 text-white border-emerald-800 shadow-xs ring-2 ring-emerald-400/50'
                            : 'bg-white text-emerald-900 border-emerald-200 hover:bg-emerald-100'
                        }`}
                      >
                        🌿 {areaName}
                      </button>
                    ))}
                  </div>
                  <div>
                    <input
                      type="text"
                      placeholder="Atau rincian titik lokasi (contoh: Area Pos 1 - Dekat Gapura Utama)"
                      value={jbArea}
                      onChange={(e) => setJbArea(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-lg border border-emerald-300 bg-white font-medium text-xs text-slate-800 focus:ring-2 focus:ring-emerald-500 mt-1"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Target Unit:</label>
                    <select
                      value={jbUnit}
                      onChange={(e) => setJbUnit(e.target.value as UnitType)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-medium focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="Semua Unit">Semua Unit</option>
                      <option value="TK">TK</option>
                      <option value="SD">SD</option>
                      <option value="SMP">SMP</option>
                      <option value="Pelangi Direktorat">Pelangi Direktorat</option>
                      <option value="Ar Razi">Ar Razi</option>
                      <option value="Khaldun">Khaldun</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Area Lokasi:</label>
                    <input
                      type="text"
                      placeholder="Contoh: Selasar Lantai 2"
                      value={jbArea}
                      onChange={(e) => setJbArea(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-medium focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Target Waktu Pengerjaan:</label>
                <input
                  type="text"
                  placeholder="Contoh: 13:00 - 15:30 WIB atau Segera (Insidental)"
                  value={jbTime}
                  onChange={(e) => setJbTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-medium focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Target Penugasan: Hanya Tim Sendiri */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block font-bold text-slate-800">Target Petugas Pelaksana:</label>
                  <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 font-bold text-[10px]">
                    Tim Divisi {kordDivision} ({divisionStaff.length} orang)
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setJbAssignmentType('all');
                      setJbSelectedUserIds([]);
                    }}
                    className={`py-2 px-3 rounded-xl border font-bold text-center transition cursor-pointer text-xs ${
                      jbAssignmentType === 'all'
                        ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    Semua Tim {kordDivision}
                  </button>
                  <button
                    type="button"
                    onClick={() => setJbAssignmentType('specific')}
                    className={`py-2 px-3 rounded-xl border font-bold text-center transition cursor-pointer text-xs ${
                      jbAssignmentType === 'specific'
                        ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    Pilih Petugas Tertentu
                  </button>
                </div>

                {jbAssignmentType === 'specific' && (
                  <div className="space-y-2 pt-2 border-t border-slate-200 animate-in fade-in">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-600">
                        Pilih staff ({jbSelectedUserIds.length} dipilih):
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const staffList = divisionStaff.map((u) => u.id);
                            setJbSelectedUserIds(staffList);
                          }}
                          className="text-amber-600 hover:underline font-bold"
                        >
                          Pilih Semua
                        </button>
                        <span>•</span>
                        <button
                          type="button"
                          onClick={() => setJbSelectedUserIds([])}
                          className="text-rose-600 hover:underline font-bold"
                        >
                          Reset
                        </button>
                      </div>
                    </div>

                    <div className="max-h-36 overflow-y-auto space-y-1 bg-white p-2 rounded-xl border border-slate-200">
                      {divisionStaff.map((u) => {
                        const isChecked = jbSelectedUserIds.includes(u.id);
                        return (
                          <label
                            key={u.id}
                            className={`flex items-center gap-2 p-1.5 rounded-lg border text-xs cursor-pointer transition ${
                              isChecked
                                ? 'bg-amber-50 border-amber-300 font-bold text-amber-900'
                                : 'bg-white border-transparent hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setJbSelectedUserIds([...jbSelectedUserIds, u.id]);
                                } else {
                                  setJbSelectedUserIds(jbSelectedUserIds.filter((id) => id !== u.id));
                                }
                              }}
                              className="rounded text-amber-600 focus:ring-amber-500"
                            />
                            <span className="truncate">{u.name}</span>
                            <span className="text-[10px] text-slate-400 font-normal ml-auto">
                              Unit {u.unit} {u.role === 'kordinator' ? '(Kord)' : ''}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                <p className="text-[10px] text-slate-500 italic">
                  * Sesuai ketentuan, Kordinator hanya dapat menugaskan tim divisinya sendiri ({kordDivision}). Penugasan lintas divisi dilakukan oleh Admin.
                </p>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreatingJob(false)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-300 font-bold hover:bg-slate-100 transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className={`flex-2 py-2.5 rounded-xl font-bold shadow-md transition cursor-pointer text-white flex items-center justify-center gap-2 ${
                    jbTaskType === 'insidental'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-slate-900 hover:bg-slate-800'
                  }`}
                >
                  {jbTaskType === 'insidental' ? <Zap className="w-4 h-4" /> : <Sparkles className="w-4 h-4 text-amber-400" />}
                  <span>Publikasikan {jbTaskType === 'insidental' ? 'Tugas Insidental' : 'Job Bareng'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TAB 2: PENILAIAN MINGGUAN (1-4 DENGAN 15 KATEGORI / 4 KRITERIA PLH) */}
      {activeKordTab === 'weekly_rating' && (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-xs space-y-5 animate-in fade-in duration-150">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100 flex-wrap">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                kordDivision === 'PLH' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-amber-50 border-amber-200 text-amber-700'
              }`}>
                {kordDivision === 'PLH' ? <TreePine className="w-5 h-5" /> : <Award className="w-5 h-5" />}
              </div>
              <div>
                <h3 className="font-bold text-base text-slate-900 tracking-tight">
                  Form Penilaian Mingguan Kordinator {kordDivision === 'PLH' ? 'PLH (4 Kriteria Kinerja)' : 'OB (15 Kategori SOP)'}
                </h3>
                <p className="text-xs text-slate-500">
                  {kordDivision === 'PLH'
                    ? 'Evaluasi mingguan khusus tim PLH mencakup 4 kriteria: Kerapihan taman area, Keaktifan job bareng, Masukan/inisiatif, dan Kebersihan di wilayahnya.'
                    : 'Evaluasi mingguan per-petugas mencakup 15 kategori kebersihan & sanitasi standar Lazuardi GCS.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-amber-600" />
                Tanggal Evaluasi (Sabtu):
              </span>
              <select
                value={selectedSaturdayDate}
                onChange={(e) => setSelectedSaturdayDate(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-bold text-xs text-slate-800 focus:ring-2 focus:ring-amber-500 shadow-2xs"
              >
                {saturdayOptions.map((opt) => (
                  <option key={opt.isoDate} value={opt.isoDate}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {scoreSuccessMsg && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs font-semibold flex items-center gap-2 shadow-2xs">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{scoreSuccessMsg}</span>
            </div>
          )}

          <form onSubmit={handleScoreSubmit} className="space-y-5 text-xs">
            {/* Choose Target Staff */}
            <div className="bg-slate-50/80 p-4 rounded-xl border border-slate-200/80 space-y-2.5">
              <label className="block font-bold text-slate-800 text-xs">
                Pilih Petugas {kordDivision === 'PLH' ? 'PLH (Lingkungan Hidup)' : 'OB / OG'} yang Dievaluasi:
              </label>

              {kordDivision === 'PLH' && divisionStaff.length > 0 && (
                <div className="space-y-1 pt-0.5">
                  <span className="text-[10.5px] font-bold text-emerald-900 block">Pilih Cepat Petugas per 5 Wilayah PLH:</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {divisionStaff.map((u) => {
                      const isSelected = selectedStaffId === u.id;
                      const areaName = u.assignedArea || u.unit || 'Area PLH';
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => setSelectedStaffId(u.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                            isSelected
                              ? 'bg-emerald-700 text-white border-emerald-800 shadow-sm'
                              : 'bg-white text-emerald-950 border-emerald-300 hover:bg-emerald-50'
                          }`}
                        >
                          <MapPin className={`w-3.5 h-3.5 ${isSelected ? 'text-emerald-200' : 'text-emerald-600'}`} />
                          <span>{areaName}: {u.name.replace(/\(PLH\)/gi, '').trim()}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <select
                value={selectedStaffId}
                onChange={(e) => setSelectedStaffId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500 text-xs sm:text-sm"
              >
                {divisionStaff.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} — Area {u.assignedArea || u.unit} (Divisi: {u.division || 'PLH'})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 mt-1">
                * Kordinator PLH dapat mengevaluasi seluruh 5 staf area PLH (Pos 1, Pos 2, Area Khaldun, Area Ex Minifarm, dan Area Kolam Renang). Nilai ini hanya dapat dilihat oleh Kordinator dan Admin.
              </p>
            </div>

            {/* Quick Presets & Scale Legend */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-sky-50/60 border border-sky-200/70 rounded-xl">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-bold text-sky-950">Atur Cepat:</span>
                <button
                  type="button"
                  onClick={() => handleSetAllCategories(4)}
                  className="px-2.5 py-1 bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-800 font-bold text-[11px] rounded-lg cursor-pointer transition shadow-2xs"
                >
                  Semua Nilai 4 ({kordDivision === 'PLH' ? 'Sangat Baik' : 'Kinclong'})
                </button>
                <button
                  type="button"
                  onClick={() => handleSetAllCategories(3)}
                  className="px-2.5 py-1 bg-white hover:bg-sky-50 border border-sky-300 text-sky-800 font-bold text-[11px] rounded-lg cursor-pointer transition shadow-2xs"
                >
                  Semua Nilai 3 (Standar Baik)
                </button>
              </div>

              <div className="text-[10px] text-slate-600 font-medium flex items-center gap-2">
                <span>Skala: 1 (Kurang)</span>
                <span>•</span>
                <span>2 (Cukup)</span>
                <span>•</span>
                <span>3 (Baik)</span>
                <span>•</span>
                <span>4 (Sangat Baik / Bersih)</span>
              </div>
            </div>

            {/* Categories Scoring Grid (4 PLH vs 15 OB) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-slate-900 text-xs tracking-tight">
                  {kordDivision === 'PLH'
                    ? '4 Kriteria Penilaian Kinerja Petugas PLH:'
                    : 'Daftar 15 Kategori Penilaian Kebersihan Wajib OB:'}
                </h4>
                <span className="text-[11px] text-slate-500 font-semibold">
                  {kordDivision === 'PLH' ? '4 Kriteria Khusus PLH' : '15 Kategori Wajib Lazuardi'}
                </span>
              </div>

              <div className={`grid gap-2.5 ${kordDivision === 'PLH' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 md:grid-cols-2'}`}>
                {activeEvaluationCategories.map((category, idx) => {
                  const currentCatScore = categoryScores[category] || 4;
                  return (
                    <div
                      key={category}
                      className={`p-3.5 bg-white border rounded-xl space-y-2 hover:border-slate-300 transition shadow-2xs ${
                        kordDivision === 'PLH' ? 'border-emerald-200/90 bg-linear-to-b from-white to-emerald-50/20' : 'border-slate-200/90'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-6 h-6 rounded-full font-bold text-xs flex items-center justify-center shrink-0 ${
                            kordDivision === 'PLH' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                          }`}>
                            {idx + 1}
                          </span>
                          <span className="font-bold text-slate-900 text-xs truncate">
                            {category}
                          </span>
                        </div>
                        <span
                          className={`font-black text-xs px-2.5 py-0.5 rounded-md border ${getScoreBadgeColor(
                            currentCatScore
                          )}`}
                        >
                          Skor: {currentCatScore}
                        </span>
                      </div>

                      {/* 1 - 4 Button Selectors */}
                      <div className="grid grid-cols-4 gap-1.5">
                        {[1, 2, 3, 4].map((num) => {
                          const isSelected = currentCatScore === num;
                          return (
                            <button
                              key={num}
                              type="button"
                              onClick={() => handleCategoryScoreChange(category, num)}
                              className={`py-1.5 px-2 rounded-lg font-bold text-xs transition cursor-pointer flex flex-col items-center justify-center ${
                                isSelected
                                  ? num === 4
                                    ? 'bg-emerald-600 text-white shadow-xs ring-2 ring-emerald-400/50'
                                    : num === 3
                                    ? 'bg-sky-600 text-white shadow-xs ring-2 ring-sky-400/50'
                                    : num === 2
                                    ? 'bg-amber-500 text-white shadow-xs ring-2 ring-amber-400/50'
                                    : 'bg-rose-600 text-white shadow-xs ring-2 ring-rose-400/50'
                                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                              }`}
                            >
                              <span className="text-sm font-black">{num}</span>
                              <span className="text-[9px] font-medium leading-none opacity-90">
                                {num === 4 ? 'Sangat Baik' : num === 3 ? 'Standar Baik' : num === 2 ? 'Cukup' : 'Kurang'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Kepala Unit Score Notice & Live Accumulation Projection */}
            {matchedExistingScore?.kepalaUnitScore !== undefined && (
              <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-2xl flex items-start justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-extrabold text-indigo-950 flex items-center gap-1.5">
                      <span>🏛️</span>
                      <span>Nilai Kepala Unit ({matchedExistingScore.kepalaUnitName || 'Kepala Unit'}):</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-indigo-200 text-indigo-900 font-black">
                      ⭐ {matchedExistingScore.kepalaUnitScore.toFixed(2)} / 4.0
                    </span>
                  </div>
                  {matchedExistingScore.kepalaUnitNotes && (
                    <p className="text-indigo-800 italic text-[11px]">
                      "{matchedExistingScore.kepalaUnitNotes}"
                    </p>
                  )}
                  <p className="text-[10px] text-indigo-600 font-bold mt-0.5">
                    🌟 Hasil Akumulasi Gabungan: <strong>{((matchedExistingScore.kepalaUnitScore + currentAverageScore) / 2).toFixed(2)} / 4.00</strong> (50% Kordinator + 50% Kepala Unit)
                  </p>
                </div>
              </div>
            )}

            {/* Average Result Summary Banner */}
            <div className="p-4 bg-slate-900 text-white rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-md border border-slate-800">
              <div>
                <span className="text-[11px] font-bold text-amber-400 uppercase tracking-wider block">
                  Rata-rata Nilai Mingguan (Skala 1 - 4)
                </span>
                <h3 className="text-sm font-bold text-slate-200">
                  {getScoreDescription(Math.round(currentAverageScore))}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-3xl font-black text-amber-300">
                  {currentAverageScore.toFixed(2)}
                </span>
                <span className="text-xs text-slate-400 font-bold">/ 4.00</span>
              </div>
            </div>

            {/* Evaluator Notes */}
            <div>
              <label className="block font-bold text-slate-800 mb-1 text-xs">
                Catatan & Arahan Kordinator untuk Petugas ({saturdayOptions.find((o) => o.isoDate === selectedSaturdayDate)?.formattedFull || formatSaturdayDate(selectedSaturdayDate)}):
              </label>
              <textarea
                rows={3}
                value={scoreNotes}
                onChange={(e) => setScoreNotes(e.target.value)}
                placeholder={
                  kordDivision === 'PLH'
                    ? 'Tuliskan catatan detail (misal: Kerapihan rumput di Area Pos 1 sangat baik, evakuasi dahan patah cepat tanggap, pertahankan kebersihan selokan luar)...'
                    : 'Tuliskan catatan detail (misal: Lantai koridor dan nat sudah sangat bersih, perhatikan sela debu di atas rak dan daun tanaman indoor)...'
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500 text-slate-800 text-xs leading-relaxed"
              />
            </div>

            <button
              type="submit"
              className="w-full py-3.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm transition cursor-pointer"
            >
              <Award className="w-4 h-4 text-amber-400" />
              <span>
                Simpan Penilaian {kordDivision === 'PLH' ? '4 Kriteria PLH' : '15 Kategori OB'} ({saturdayOptions.find((o) => o.isoDate === selectedSaturdayDate)?.formattedFull || formatSaturdayDate(selectedSaturdayDate)})
              </span>
            </button>
          </form>

          {/* History of Weekly Scores with Category Breakdown */}
          <div className="pt-5 border-t border-slate-100 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-slate-900 text-xs sm:text-sm flex items-center gap-1.5">
                <FileSpreadsheet className="w-4 h-4 text-sky-600" />
                <span>Riwayat Penilaian Mingguan Petugas {kordDivision} (Kordinator & Admin):</span>
              </h4>
              <span className="text-[11px] text-slate-500 font-semibold">
                {divisionWeeklyScores.length} Data Tersimpan
              </span>
            </div>

            <div className="space-y-2.5">
              {divisionWeeklyScores.slice(0, visibleScoresCount).map((ws) => {
                const isExpanded = expandedScoreId === ws.id;
                const formattedDate = ws.saturdayDate ? formatSaturdayDate(ws.saturdayDate) : (ws.dateRange || `Evaluasi Pekan Ini`);
                return (
                  <div
                    key={ws.id}
                    className="p-3.5 bg-slate-50/90 border border-slate-200/80 rounded-xl space-y-2.5 text-xs transition"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 text-xs sm:text-sm">
                            {ws.userName}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-800 font-semibold text-[10px]">
                            Unit {ws.unit}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-bold text-[10px] flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-amber-700" />
                            {formattedDate}
                          </span>
                          <span className={`px-2 py-0.5 rounded-md font-bold text-[10px] ${
                            ws.evaluationType === 'PLH_4' || ws.division === 'PLH'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-sky-100 text-sky-800'
                          }`}>
                            {ws.evaluationType === 'PLH_4' || ws.division === 'PLH' ? '🌿 4 Kriteria PLH' : '🧹 15 Kategori OB'}
                          </span>
                          {ws.evaluatorRole === 'gabungan' && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                              ✨ Gabungan Terakumulasi
                            </span>
                          )}
                        </div>
                        <p className="text-slate-600 text-[11px] mt-0.5 italic">
                          "{ws.notes}"
                        </p>
                        {ws.kepalaUnitNotes && ws.kepalaUnitNotes !== ws.notes && (
                          <p className="text-indigo-700 text-[11px] mt-0.5 italic">
                            KU ({ws.kepalaUnitName || 'Kepala Unit'}): "{ws.kepalaUnitNotes}"
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {ws.kepalaUnitScore !== undefined && (
                          <div className="px-2 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200 text-[10px]">
                            <span className="text-indigo-700 font-bold">KU: </span>
                            <span className="font-black text-indigo-900">{ws.kepalaUnitScore.toFixed(2)}</span>
                          </div>
                        )}
                        <span
                          className={`text-xs sm:text-sm font-black px-2.5 py-1 rounded-lg border ${getScoreBadgeColor(
                            ws.accumulatedScore ?? ws.score
                          )}`}
                        >
                          ⭐ {(ws.accumulatedScore ?? ws.score).toFixed(2)} / 4.0
                        </span>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedScoreId(isExpanded ? null : ws.id)
                          }
                          className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <span>{isExpanded ? 'Tutup Detail' : ws.evaluationType === 'PLH_4' || ws.division === 'PLH' ? '4 Kriteria' : '15 Kategori'}</span>
                          {isExpanded ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Expandable Category Breakdown */}
                    {isExpanded && ws.categoryScores && (
                      <div className="pt-2 border-t border-slate-200 space-y-2 animate-in fade-in duration-150">
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                          {ws.evaluationType === 'PLH_4' || ws.division === 'PLH'
                            ? 'Rincian Nilai 4 Kriteria PLH:'
                            : 'Rincian Nilai 15 Kategori OB:'}
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1.5">
                          {Object.entries(ws.categoryScores).map(([cat, val]) => {
                            const scoreNum = typeof val === 'number' ? val : Number(val) || 4;
                            return (
                              <div
                                key={cat}
                                className="p-2 bg-white rounded-lg border border-slate-200/80 flex items-center justify-between text-[11px]"
                              >
                                <span className="text-slate-700 truncate pr-1 font-medium">
                                  {cat}
                                </span>
                                <span
                                  className={`font-black px-2 py-0.5 rounded text-xs ${getScoreBadgeColor(
                                    scoreNum
                                  )}`}
                                >
                                  {scoreNum}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                        <div className="flex justify-between items-center text-[10px] text-slate-400 pt-1">
                          <span>Dinilai oleh: {ws.kordinatorName || 'Kordinator'}</span>
                          <span className="font-semibold text-slate-600">
                            {ws.evaluationType === 'PLH_4' || ws.division === 'PLH'
                              ? '🌿 Evaluasi Kinerja PLH'
                              : '🧹 Standar Kebersihan OB'}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              {divisionWeeklyScores.length > visibleScoresCount && (
                <button
                  type="button"
                  onClick={() => setVisibleScoresCount((c) => c + 20)}
                  className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition cursor-pointer"
                >
                  Tampilkan Lebih Banyak ({divisionWeeklyScores.length - visibleScoresCount} evaluasi lagi)
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: INSPEKSI SEMUA UNIT */}
      {activeKordTab === 'inspect_all' && (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4 animate-in fade-in duration-150">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-base text-slate-900 tracking-tight">
                Inspeksi Lintas Seluruh Unit
              </h3>
              <p className="text-xs text-slate-500">
                Kordinator memiliki wewenang menginspeksi seluruh unit sekolah Lazuardi GCS (Penilaian status Standar Kebersihan & Checklist).
              </p>
            </div>
            <button
              onClick={onOpenPeerInspectionModal}
              className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 shadow-xs transition cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-sky-400" />
              <span>+ Mulai Inspeksi Unit</span>
            </button>
          </div>

          {/* Inspection Records List */}
          <div className="space-y-2.5">
            {divisionPeerInspections.length > 0 ? (
              divisionPeerInspections.slice(0, visibleInspectionsCount).map((p) => {
                const isCompliant = p.status === 'Sesuai Standar Kebersihan' || p.status === 'Sesuai Standar SOP' || !p.status;
                const passedCount = p.checklistItems ? p.checklistItems.filter((c) => c.passed).length : 0;
                const totalChecklist = p.checklistItems ? p.checklistItems.length : 0;

                return (
                  <div
                    key={p.id}
                    className={`p-3.5 border rounded-xl space-y-1.5 text-xs transition ${
                      isCompliant
                        ? 'bg-emerald-50/40 border-emerald-200/80'
                        : 'bg-rose-50/40 border-rose-200/80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">
                          {p.targetUserName || p.inspectedUserName} (Unit {p.targetUnit || p.inspectedUnit})
                        </span>
                        <span className="text-slate-500">• Diinspeksi oleh {p.inspectorName}</span>
                      </div>
                      <span
                        className={`font-bold px-2.5 py-0.5 rounded-lg border text-[11px] flex items-center gap-1 ${
                          isCompliant
                            ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                            : 'bg-rose-100 text-rose-900 border-rose-300'
                        }`}
                      >
                        {isCompliant ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-700" /> Sesuai Standar Kebersihan
                          </>
                        ) : (
                          <>
                            <AlertCircle className="w-3 h-3 text-rose-700" /> Ada Temuan
                          </>
                        )}
                      </span>
                    </div>

                    <p className="text-slate-700">
                      <strong>Area:</strong> {p.area} — <em>"{p.notes || 'Pemeriksaan rutin'}"</em>
                    </p>

                    <div className="flex items-center gap-2 text-[10px] text-slate-500">
                      <span>Tanggal: {p.date}</span>
                      {totalChecklist > 0 && (
                        <span>• {passedCount} / {totalChecklist} Checklist Lolos</span>
                      )}
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="p-6 text-center text-slate-400 text-xs">Belum ada inspeksi unit tim {kordDivision}.</p>
            )}
            {divisionPeerInspections.length > visibleInspectionsCount && (
              <button
                type="button"
                onClick={() => setVisibleInspectionsCount((c) => c + 20)}
                className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition cursor-pointer"
              >
                Tampilkan Lebih Banyak ({divisionPeerInspections.length - visibleInspectionsCount} inspeksi lagi)
              </button>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: TUGAS HARIAN SAYA (Kordinator juga mengerjakan tugas) */}
      {activeKordTab === 'my_tasks' && (
        <div className="space-y-3 animate-in fade-in duration-150">
          <div className="bg-sky-50/80 border border-sky-200 rounded-xl p-3 text-xs text-sky-950 flex items-center justify-between">
            <span>
              <strong>Peran Kordinator {kordDivision}:</strong> Selain memonitor dan memberi nilai, Kordinator juga
              mengerjakan tugas standar kebersihan di unit kerjanya.
            </span>
          </div>

          <UserTaskView
            activeUser={activeUser}
            masterTasks={masterTasks.filter((t) => (t.division || 'OB') === kordDivision)}
            taskLogs={taskLogs.filter((l) => (l.division || 'OB') === kordDivision)}
            jobBarengList={divisionJobBareng}
            dinasRequests={dinasRequests.filter((d) => (d.division || 'OB') === kordDivision)}
            peerInspections={divisionPeerInspections}
            weeklyScores={divisionWeeklyScores}
            onStartTask={onStartTask}
            onJoinJobBareng={onJoinJobBareng}
            onCompleteJobBareng={onCompleteJobBareng}
            onOpenDinasModal={onOpenDinasModal}
            onOpenPeerInspectionModal={onOpenPeerInspectionModal}
          />
        </div>
      )}

      {/* TAB 5: WORK ORDER POHON & ROLLING PIKET MASJID - EKSKLUSIF KORDINATOR PLH */}
      {activeKordTab === 'plh_pohon' && isPLHKordinator && (
        <div className="space-y-4 animate-in fade-in duration-150">
          <MasjidRollingCard activeUser={activeUser} />
          <TreeWorkOrderView activeUser={activeUser} />
        </div>
      )}

      {/* TAB 6: DIAGRAM INISIATIF TUGAS TAMBAHAN */}
      {activeKordTab === 'inisiatif' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          <InitiativeDiagramSection
            activeUser={activeUser}
            allUsers={allUsers}
            isCoordinator={true}
          />
        </div>
      )}

      {/* Photo Preview Modal */}
      {photoPreview && (
        <div
          onClick={() => setPhotoPreview(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-xs cursor-pointer animate-in fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-lg w-full bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl p-4 space-y-3 cursor-default"
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-800 text-white">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-sky-400" />
                <span className="font-bold text-xs">📷 Pratinjau Foto Watermark Live</span>
              </div>
              <button
                type="button"
                onClick={() => setPhotoPreview(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Image Container with Fallback */}
            <div className="relative rounded-xl overflow-hidden bg-black/60 min-h-[220px] max-h-[68vh] flex items-center justify-center">
              <img
                src={formatGoogleDriveImageUrl(photoPreview)}
                alt="Bukti Foto Live Watermark"
                referrerPolicy="no-referrer"
                className="w-full h-auto max-h-[65vh] object-contain rounded-xl"
                onError={(e) => {
                  const target = e.currentTarget;
                  const fallbackSrc = getGoogleDriveThumbnailFallback(photoPreview);
                  if (fallbackSrc && target.src !== fallbackSrc) {
                    target.src = fallbackSrc;
                  } else {
                    target.style.display = 'none';
                    const fallback = target.nextElementSibling as HTMLElement;
                    if (fallback) fallback.style.display = 'flex';
                  }
                }}
              />
              <div
                style={{ display: 'none' }}
                className="flex-col items-center justify-center p-6 text-center text-slate-300 space-y-2.5"
              >
                <AlertTriangle className="w-8 h-8 text-amber-400" />
                <p className="text-xs font-medium text-slate-200">
                  Foto tersimpan di Google Drive. Klik tombol di bawah untuk membuka foto langsung di Google Drive / Tab Baru.
                </p>
                <a
                  href={getGoogleDriveViewLink(photoPreview)}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs inline-flex items-center gap-1.5 transition shadow-sm"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Buka Gambar di Tab Baru
                </a>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
              <a
                href={getGoogleDriveViewLink(photoPreview)}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 bg-sky-600/30 border border-sky-500/50 hover:bg-sky-600/50 text-sky-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>Buka di Google Drive ↗</span>
              </a>

              <button
                type="button"
                onClick={() => setPhotoPreview(null)}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs cursor-pointer transition"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Filter Unduh PDF Work Order (Harian / Mingguan / Bulanan / Semua Waktu) */}
      <WorkOrderPdfFilterModal
        isOpen={showWoPdfModal}
        onClose={() => setShowWoPdfModal(false)}
        allUsers={allUsers}
        onRefreshFromStorage={onRefreshFromStorage}
        lockedDivision={kordDivision}
        initialUnit={woPdfInitialUnit}
        initialStartDate={today}
        initialEndDate={today}
        initialPeriodType="daily"
      />
    </div>
  );
};
