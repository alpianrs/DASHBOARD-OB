import React, { useState, useEffect, useMemo } from 'react';
import {
  BarChart as BarChartIcon,
  PieChart as PieChartIcon,
  TrendingUp,
  Calendar,
  Filter,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Users,
  Sparkles,
  Plane,
  Building2,
  FileSpreadsheet,
  FolderSync,
  Plus,
  Edit2,
  Trash2,
  Star,
  ExternalLink,
  Download,
  Eye,
  Check,
  X,
  RefreshCw,
  Search,
  Copy,
  Coffee,
  CalendarOff,
  SunMedium,
  XCircle,
  ClipboardCheck,
  Trophy,
  Award,
  Link2,
  CheckCircle,
  HelpCircle,
  Image as ImageIcon,
  Zap,
  Camera,
  Upload,
  Folder,
  TreePine,
  Printer,
  FileText,
  MapPin,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts';
import {
  User,
  MasterTask,
  TaskLog,
  JobBareng,
  DinasRequest,
  PeerInspection,
  WeeklyScore,
  SyncConfig,
  HolidayConfig,
  UnitType,
  UserRole,
  EVALUATION_CATEGORIES,
  PLH_AREAS,
  PLH_UNITS,
  normalizePlhArea,
} from '../types';
import { StorageService, isTaskAssignedToUser } from '../services/storage';
import { GOOGLE_APPS_SCRIPT_CODE, GoogleSheetsService } from '../services/googleSheets';
import { MasjidRollingCard } from './MasjidRollingCard';
import { TreeWorkOrderView } from './TreeWorkOrderView';
import { InitiativeDiagramSection } from './InitiativeDiagramSection';
import { WorkOrderPdfFilterModal } from './WorkOrderPdfFilterModal';
import { AdminPdfSectionKey, generateJobBarengPdf, printHtmlAsPdf } from '../utils/pdfGenerator';
import {
  formatGoogleDriveImageUrl,
  getGoogleDriveViewLink,
  extractGoogleDriveFileId,
  getGoogleDriveThumbnailFallback,
} from '../utils/driveHelper';
import { parseInstructionSteps } from '../utils/instructionHelper';
import {
  getJakartaDateString,
  getJakartaHour,
  formatJakartaDisplayDate,
  isMasterTaskActive,
  isSameDay,
  normalizeDateString,
  isJakartaWeekend,
  countWorkdaysExcludingWeekend,
  getMonthStartAndEnd,
} from '../utils/dateHelper';
import { getMondayOfWeek, getSundayOfWeek } from '../utils/masjidRolling';
import {
  getSaturdayOptionsList,
  formatSaturdayDate,
  toISODateString,
} from '../utils/saturdayHelper';

interface AdminDashboardProps {
  activeUser: User;
  allUsers: User[];
  masterTasks: MasterTask[];
  taskLogs: TaskLog[];
  jobBarengList: JobBareng[];
  dinasRequests: DinasRequest[];
  peerInspections: PeerInspection[];
  weeklyScores: WeeklyScore[];
  syncConfig: SyncConfig;
  onUpdateUser: (user: User) => void;
  onAddUser: (user: User) => void;
  onAddMasterTask: (task: MasterTask) => void;
  onUpdateMasterTask: (task: MasterTask) => void;
  onDeleteMasterTask: (taskId: string) => void;
  onCreateJobBareng: (job: JobBareng) => void;
  onApproveDinas: (requestId: string, approve: boolean) => void;
  onUpdateTaskLog?: (taskLog: TaskLog) => void;
  onDeleteTaskLog?: (logId: string) => void;
  onTriggerSync: () => void;
  onRefreshFromStorage?: () => void;
  onSubmitWeeklyScore?: (score: WeeklyScore) => void;
}

const COLORS = ['#10B981', '#F59E0B', '#3B82F6', '#EC4899', '#8B5CF6', '#06B6D4'];

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  activeUser,
  allUsers,
  masterTasks,
  taskLogs,
  jobBarengList,
  dinasRequests,
  peerInspections,
  weeklyScores,
  syncConfig,
  onUpdateUser,
  onAddUser,
  onAddMasterTask,
  onUpdateMasterTask,
  onDeleteMasterTask,
  onCreateJobBareng,
  onApproveDinas,
  onUpdateTaskLog,
  onDeleteTaskLog,
  onTriggerSync,
  onRefreshFromStorage,
  onSubmitWeeklyScore,
}) => {
  const isKepalaUnit = activeUser.role === 'kepala_unit';
  const kepalaUnitLockedUnit = isKepalaUnit ? (activeUser.unit || 'TK') : null;

  const [adminTab, setAdminTab] = useState<
    'analytics' | 'rekap_tugas' | 'job_bareng' | 'dinas_luar' | 'evaluasi_unit' | 'manajemen_user' | 'master_task' | 'hari_libur' | 'google_sync' | 'pohon_masjid' | 'inisiatif_diagram'
  >(isKepalaUnit ? 'evaluasi_unit' : 'analytics');

  // Guard: Kepala Unit tidak memiliki akses ke Master Standar Kebersihan
  useEffect(() => {
    if (isKepalaUnit && (adminTab === 'master_task' || adminTab === 'hari_libur' || adminTab === 'google_sync')) {
      setAdminTab('evaluasi_unit');
    }
  }, [isKepalaUnit, adminTab]);

  // Date filtering state using Jakarta (WIB) timezone
  const todayStr = getJakartaDateString();
  const [dateFilterMode, setDateFilterMode] = useState<'today' | 'week' | '7days' | 'month' | 'all' | 'custom'>('today');
  const [startDate, setStartDate] = useState<string>(todayStr);
  const [endDate, setEndDate] = useState<string>(todayStr);
  const [selectedUnitFilter, setSelectedUnitFilter] = useState<string>(
    isKepalaUnit ? (activeUser.unit || 'TK') : 'Semua'
  );
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>('Semua');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showWoPdfModal, setShowWoPdfModal] = useState<boolean>(false);
  const [pdfInitialSections, setPdfInitialSections] = useState<AdminPdfSectionKey[] | undefined>(undefined);
  const [pdfInitialPeriodOverride, setPdfInitialPeriodOverride] = useState<'daily' | 'weekly' | 'monthly' | 'all' | undefined>(undefined);

  const openAdminPdfModal = (
    sections?: AdminPdfSectionKey[],
    periodOverride?: 'daily' | 'weekly' | 'monthly' | 'all'
  ) => {
    setPdfInitialSections(sections);
    setPdfInitialPeriodOverride(periodOverride);
    setShowWoPdfModal(true);
  };
  const [rekapVisibleCount, setRekapVisibleCount] = useState<number>(50);
  const [evalVisibleCount, setEvalVisibleCount] = useState<number>(25);
  const [jobBarengVisibleCount, setJobBarengVisibleCount] = useState<number>(20);
  const [masterTaskVisibleCount, setMasterTaskVisibleCount] = useState<number>(30);

  const triggerBackgroundFullHistoryPull = (checkDateStr?: string) => {
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const thresholdStr = getJakartaDateString(sevenDaysAgo);
    if (!checkDateStr || checkDateStr < thresholdStr) {
      GoogleSheetsService.pullAllHistoryFromSheets()
        .then((res) => {
          if (res.success && onRefreshFromStorage) {
            onRefreshFromStorage();
          }
        })
        .catch(console.warn);
    }
  };

  // Holiday / Schedule Configuration State
  const [holidayConfig, setHolidayConfig] = useState<HolidayConfig>(() =>
    StorageService.getHolidayConfig()
  );
  const [newHolidayDate, setNewHolidayDate] = useState<string>('');
  const [holidaySaveStatus, setHolidaySaveStatus] = useState<string | null>(null);

  // Google Apps Script Copy Feedback & Web App URL
  const [copiedScript, setCopiedScript] = useState<boolean>(false);
  const [webAppUrlInput, setWebAppUrlInput] = useState<string>(
    () => syncConfig.webAppUrl || StorageService.getSyncConfig().webAppUrl || ''
  );
  const [webAppUrlSaved, setWebAppUrlSaved] = useState<boolean>(false);

  // Selected Photo Preview
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);

  // Google Drive Tester & Converter Tool State
  const [driveTestUrl, setDriveTestUrl] = useState<string>('');
  const [driveTestResult, setDriveTestResult] = useState<{
    original: string;
    formatted: string;
    viewLink: string;
    fileId: string | null;
    isValid: boolean;
  } | null>(null);

  const handleTestDriveUrl = () => {
    if (!driveTestUrl.trim()) {
      setDriveTestResult(null);
      return;
    }
    const fileId = extractGoogleDriveFileId(driveTestUrl);
    const formatted = formatGoogleDriveImageUrl(driveTestUrl);
    const viewLink = getGoogleDriveViewLink(driveTestUrl, syncConfig.driveFolderId);
    setDriveTestResult({
      original: driveTestUrl.trim(),
      formatted,
      viewLink,
      fileId,
      isValid: !!fileId || driveTestUrl.startsWith('http'),
    });
  };

  // Job Bareng / Tugas Insidental Modal State
  const [isCreatingJob, setIsCreatingJob] = useState<boolean>(false);
  const [jbTitle, setJbTitle] = useState<string>('');
  const [jbDescription, setJbDescription] = useState<string>('');
  const [jbUnit, setJbUnit] = useState<UnitType>('Semua Unit');
  const [jbArea, setJbArea] = useState<string>('Area Sekolah');
  const [jbTime, setJbTime] = useState<string>('13:00 - 15:30 WIB');
  const [jbAssignmentType, setJbAssignmentType] = useState<'all' | 'specific'>('all');
  const [jbSelectedUserIds, setJbSelectedUserIds] = useState<string[]>([]);
  const [jbTaskType, setJbTaskType] = useState<'job_bareng' | 'insidental'>('job_bareng');
  const [jbIncidentCategory, setJbIncidentCategory] = useState<string>('Pohon Tumbang / Dahan Patah');

  // User Management State
  const [isEditingUserModal, setIsEditingUserModal] = useState<boolean>(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [isAddingUser, setIsAddingUser] = useState<boolean>(false);
  const [newUserName, setNewUserName] = useState<string>('');
  const [newUserUsername, setNewUserUsername] = useState<string>('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('user');
  const [newUserUnit, setNewUserUnit] = useState<UnitType>('TK');
  const [newUserDivision, setNewUserDivision] = useState<'OB' | 'PLH'>('OB');
  const [newUserAssignedArea, setNewUserAssignedArea] = useState<string>('Area Pos 1');
  const [userManagementDivisionFilter, setUserManagementDivisionFilter] = useState<'Semua' | 'OB' | 'PLH' | 'Kordinator'>('Semua');
  const [userManagementSearch, setUserManagementSearch] = useState<string>('');

  // Master Task Modal State
  const [isEditingTaskModal, setIsEditingTaskModal] = useState<boolean>(false);
  const [editingTask, setEditingTask] = useState<MasterTask | null>(null);
  const [isAddingTask, setIsAddingTask] = useState<boolean>(false);
  const [taskTitle, setTaskTitle] = useState<string>('');
  const [taskCategory, setTaskCategory] = useState<'Harian' | 'Mingguan' | 'Bulanan'>('Harian');
  const [taskTiming, setTaskTiming] = useState<'pre_readiness' | 'clock_out' | 'anytime'>('pre_readiness');
  const [taskUnit, setTaskUnit] = useState<UnitType>('Semua Unit');
  const [taskArea, setTaskArea] = useState<string>('');
  const [taskAssignee, setTaskAssignee] = useState<string>('Semua Petugas');
  const [taskAssigneeFilter, setTaskAssigneeFilter] = useState<string>('Semua');
  const [taskDivision, setTaskDivision] = useState<'OB' | 'PLH'>('OB');
  const [masterTaskDivisionFilter, setMasterTaskDivisionFilter] = useState<'Semua' | 'OB' | 'PLH'>('Semua');
  const [taskInstructionsText, setTaskInstructionsText] = useState<string>('');
  const [taskPhotoRequired, setTaskPhotoRequired] = useState<boolean>(true);
  const [taskStandardPhotoUrl, setTaskStandardPhotoUrl] = useState<string>('');
  const [taskIsActive, setTaskIsActive] = useState<boolean>(true);
  const [selectedUserFilter, setSelectedUserFilter] = useState<string>('Semua');
  const [selectedDivisionFilter, setSelectedDivisionFilter] = useState<'Semua' | 'OB' | 'PLH'>(
    isKepalaUnit ? 'OB' : 'Semua'
  );
  const [jbDivision, setJbDivision] = useState<'Semua' | 'OB' | 'PLH'>('Semua');

  // Edit & Fix Task Log Modal State
  const [editingLog, setEditingLog] = useState<TaskLog | null>(null);
  const [editLogStatus, setEditLogStatus] = useState<string>('Selesai');
  const [editLogIsLate, setEditLogIsLate] = useState<boolean>(false);
  const [editLogLateReason, setEditLogLateReason] = useState<string>('');
  const [editLogPhotoUrl, setEditLogPhotoUrl] = useState<string>('');
  const [editLogNotes, setEditLogNotes] = useState<string>('');
  const [editLogKordScore, setEditLogKordScore] = useState<number | undefined>(undefined);
  const [editLogKordNotes, setEditLogKordNotes] = useState<string>('');
  const [isUploadingPhoto, setIsUploadingPhoto] = useState<boolean>(false);

  const handleOpenEditLog = (log: TaskLog) => {
    setEditingLog(log);
    setEditLogStatus(log.status || 'Selesai');
    setEditLogIsLate(Boolean(log.isLate || log.status === 'Terlambat'));
    setEditLogLateReason(log.lateReason || '');
    setEditLogPhotoUrl(log.photoUrl || '');
    setEditLogNotes(log.notes || '');
    setEditLogKordScore(log.kordinatorScore);
    setEditLogKordNotes(log.kordinatorNotes || '');
  };

  const handlePhotoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingPhoto(true);
    const reader = new FileReader();
    reader.onload = async (uploadEvent) => {
      const result = uploadEvent.target?.result as string;
      if (result) {
        setEditLogPhotoUrl(result);
        try {
          const staff = (editingLog?.userName || 'staff').replace(/\s+/g, '_');
          const filename = `bukti_admin_${staff}_${editingLog?.id || Date.now()}_${Date.now()}.jpg`;
          const uploadResult = await GoogleSheetsService.uploadPhotoToDrive(result, filename);
          if (uploadResult.driveUrl && uploadResult.driveUrl.startsWith('http')) {
            setEditLogPhotoUrl(uploadResult.driveUrl);
          }
        } catch (uploadErr) {
          console.warn('Upload to drive error on admin edit:', uploadErr);
        }
      }
      setIsUploadingPhoto(false);
    };
    reader.onerror = () => {
      setIsUploadingPhoto(false);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveEditedLog = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLog) return;

    const updatedLog: TaskLog = {
      ...editingLog,
      status: editLogStatus,
      isLate: editLogIsLate,
      lateReason: editLogIsLate ? (editLogLateReason.trim() || undefined) : (editLogLateReason.trim() || undefined),
      photoUrl: editLogPhotoUrl.trim() || undefined,
      notes: editLogNotes.trim() || undefined,
      kordinatorScore: editLogKordScore,
      kordinatorNotes: editLogKordNotes.trim() || undefined,
      verifiedByKordinator: editLogKordScore ? true : editingLog.verifiedByKordinator,
    };

    if (onUpdateTaskLog) {
      onUpdateTaskLog(updatedLog);
    } else {
      StorageService.updateTaskLog(updatedLog);
      GoogleSheetsService.logTaskToSheets(updatedLog).catch(console.warn);
    }

    setEditingLog(null);
  };

  const handleDeleteLogClick = (logId: string, taskTitle: string, staffName: string) => {
    if (window.confirm(`Yakin ingin menghapus log tugas "${taskTitle}" oleh ${staffName}? Data yang terhapus tidak dapat dikembalikan.`)) {
      if (onDeleteTaskLog) {
        onDeleteTaskLog(logId);
      } else {
        StorageService.deleteTaskLog(logId);
        GoogleSheetsService.pushAllToSheets().catch(console.warn);
      }
    }
  };

  // State Khusus Evaluasi Petugas OB oleh Kepala Unit (Akumulasi Nilai Kordinator & Kepala Unit)
  const saturdayOptionsList = getSaturdayOptionsList(12, 1);
  const initialSaturdayDate = saturdayOptionsList[0]?.isoDate || getJakartaDateString();
  const [evalStaffId, setEvalStaffId] = useState<string>('');
  const [evalSaturdayDate, setEvalSaturdayDate] = useState<string>(initialSaturdayDate);
  const [evalCategoryScores, setEvalCategoryScores] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    EVALUATION_CATEGORIES.forEach((cat) => {
      init[cat] = 4;
    });
    return init;
  });
  const [evalNotes, setEvalNotes] = useState<string>('');
  const [evalSuccessMsg, setEvalSuccessMsg] = useState<string | null>(null);
  const [evalExpandedScoreId, setEvalExpandedScoreId] = useState<string | null>(null);

  // Filter staf OB khusus unit Kepala Unit (atau seluruh OB untuk Admin FM)
  const unitOBStaffList = allUsers.filter((u) => {
    if (u.status !== 'Aktif') return false;
    if (u.role !== 'user') return false;
    if ((u.division || 'OB') !== 'OB') return false;
    if (isKepalaUnit) {
      const myUnit = (activeUser.unit || '').trim().toLowerCase();
      const uUnit = (u.unit || '').trim().toLowerCase();
      return uUnit === myUnit || uUnit.includes(myUnit) || myUnit.includes(uUnit);
    }
    return true;
  });

  // Nilai rata-rata dari form 15 kategori saat ini
  const evalScoreValues: number[] = Object.values(evalCategoryScores);
  const currentLiveEvalAvg =
    evalScoreValues.length > 0
      ? Number((evalScoreValues.reduce((a: number, b: number) => a + b, 0) / evalScoreValues.length).toFixed(2))
      : 4;

  const handleSetAllEvalCategories = (val: number) => {
    const updated: Record<string, number> = {};
    EVALUATION_CATEGORIES.forEach((cat) => {
      updated[cat] = val;
    });
    setEvalCategoryScores(updated);
  };

  const handleSaveKepalaUnitEvaluation = (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveStaffId = evalStaffId || (unitOBStaffList[0]?.id || '');
    if (!effectiveStaffId) return;
    const targetStaff = allUsers.find((u) => u.id === effectiveStaffId);
    if (!targetStaff) return;

    const matchedOption = saturdayOptionsList.find((o) => o.isoDate === evalSaturdayDate);
    const dateFormatted = matchedOption?.formattedFull || formatSaturdayDate(evalSaturdayDate);
    const targetDate = new Date(evalSaturdayDate);
    const evalYear = isNaN(targetDate.getFullYear()) ? new Date().getFullYear() : targetDate.getFullYear();

    const matchedExistingScore = weeklyScores.find(
      (w) =>
        w.userId === effectiveStaffId &&
        ((w.saturdayDate && w.saturdayDate === evalSaturdayDate) ||
          (w.dateRange && w.dateRange.includes(evalSaturdayDate)))
    );

    const newScore: WeeklyScore = {
      id: matchedExistingScore?.id || `ws-ku-${Date.now()}`,
      saturdayDate: evalSaturdayDate,
      dateRange: dateFormatted,
      weekNumber: Math.ceil(targetDate.getDate() / 7) || 1,
      year: evalYear,
      userId: targetStaff.id,
      userName: targetStaff.name,
      unit: targetStaff.unit,
      division: 'OB',
      evaluatorRole: 'kepala_unit',
      kordinatorId: matchedExistingScore?.kordinatorId,
      kordinatorName: matchedExistingScore?.kordinatorName,
      kordinatorScore: matchedExistingScore?.kordinatorScore,
      kordinatorNotes: matchedExistingScore?.kordinatorNotes,
      kepalaUnitScore: currentLiveEvalAvg,
      kepalaUnitName: `${activeUser.name} (Kepala Unit ${activeUser.unit || targetStaff.unit})`,
      kepalaUnitNotes: evalNotes.trim() || `Penilaian kebersihan OB oleh Kepala Unit ${activeUser.unit || targetStaff.unit} (${dateFormatted})`,
      kepalaUnitCategoryScores: { ...evalCategoryScores },
      categoryScores: { ...evalCategoryScores },
      notes: evalNotes.trim() || `Penilaian kebersihan OB oleh Kepala Unit ${activeUser.unit || targetStaff.unit} (${dateFormatted})`,
      score: currentLiveEvalAvg,
      timestamp: new Date().toISOString(),
    };

    if (onSubmitWeeklyScore) {
      onSubmitWeeklyScore(newScore);
    } else {
      StorageService.addWeeklyScore(newScore);
    }

    setEvalSuccessMsg(
      `Berhasil menyimpan penilaian OB untuk ${targetStaff.name} pada ${dateFormatted}! Nilai otomatis diakumulasikan dengan Kordinator.`
    );
    setTimeout(() => setEvalSuccessMsg(null), 4000);
  };

  useEffect(() => {
    setRekapVisibleCount(50);
  }, [selectedDivisionFilter, selectedUnitFilter, selectedUserFilter, selectedStatusFilter, dateFilterMode, startDate, endDate, searchQuery]);

  // Fast O(1) user lookup maps by id and lowercased name
  const userLookupMaps = useMemo(() => {
    const byId = new Map<string, User>();
    const byName = new Map<string, User>();
    for (const u of allUsers) {
      if (u.id) byId.set(u.id, u);
      if (u.name) byName.set(u.name.toLowerCase(), u);
    }
    return { byId, byName };
  }, [allUsers]);

  // Helper to check if a date string/ISO falls within the currently active global date filter
  const isDateInFilter = (dateStrOrIso?: string | null): boolean => {
    if (!dateStrOrIso) return true;
    const d = normalizeDateString(dateStrOrIso);
    if (!d) return true;
    if (dateFilterMode === 'all') return true;
    if (dateFilterMode === 'today') {
      return isSameDay(d, todayStr) || d === todayStr;
    }
    if (startDate && d < startDate) return false;
    if (endDate && d > endDate) return false;
    return true;
  };

  // Filter Task Logs according to Date, Unit, User, Division, and Status controls
  const filteredTaskLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const userFilterLower = selectedUserFilter.toLowerCase();
    return taskLogs.filter((log) => {
      const logDate = normalizeDateString(log.date) || normalizeDateString(log.timestamp);
      if (!isDateInFilter(logDate)) return false;
      if (selectedDivisionFilter !== 'Semua') {
        const logDivision = log.division || 'OB';
        if (logDivision !== selectedDivisionFilter) return false;
      }
      if (selectedUnitFilter !== 'Semua' && log.unit !== selectedUnitFilter) {
        return false;
      }
      if (selectedUserFilter !== 'Semua') {
        const uNameLower = (log.userName || '').toLowerCase();
        const matchUser =
          log.userId === selectedUserFilter ||
          (uNameLower && (uNameLower.includes(userFilterLower) || userFilterLower.includes(uNameLower)));
        if (!matchUser) return false;
      }
      if (selectedStatusFilter !== 'Semua') {
        if (selectedStatusFilter === 'Selesai') {
          if (log.status !== 'Selesai' || log.isLate) return false;
        } else if (selectedStatusFilter === 'Terlambat') {
          if (!log.isLate && log.status !== 'Terlambat') return false;
        } else if (selectedStatusFilter === 'Terlambat_SudahLapor') {
          const isLate = log.isLate || log.status === 'Terlambat';
          const hasReason = Boolean(log.lateReason && log.lateReason.trim().length > 0);
          if (!isLate || !hasReason) return false;
        } else if (selectedStatusFilter === 'Terlambat_BelumLapor') {
          const isLate = log.isLate || log.status === 'Terlambat';
          const hasReason = Boolean(log.lateReason && log.lateReason.trim().length > 0);
          if (!isLate || hasReason) return false;
        } else if (log.status !== selectedStatusFilter) {
          return false;
        }
      }
      if (q) {
        const matchName = log.userName?.toLowerCase().includes(q);
        const matchTitle = log.taskTitle?.toLowerCase().includes(q);
        const matchUnit = log.unit?.toLowerCase().includes(q);
        if (!matchName && !matchTitle && !matchUnit) return false;
      }
      return true;
    });
  }, [taskLogs, dateFilterMode, startDate, endDate, todayStr, selectedDivisionFilter, selectedUnitFilter, selectedUserFilter, selectedStatusFilter, searchQuery]);

  // Calculate Metrics
  const { totalLogs, completedLogs, lateLogs, totalCompleted, totalCompletedInFilter } = useMemo(() => {
    let comp = 0;
    let late = 0;
    let compAllStatus = 0;
    for (const l of filteredTaskLogs) {
      if (l.status === 'Selesai') compAllStatus++;
      if (l.isLate || l.status === 'Terlambat') late++;
      else if (l.status === 'Selesai') comp++;
    }
    return {
      totalLogs: filteredTaskLogs.length,
      completedLogs: comp,
      lateLogs: late,
      totalCompleted: comp + late,
      totalCompletedInFilter: compAllStatus,
    };
  }, [filteredTaskLogs]);

  // Filter Target Staff in Scope (Based on top global Division, Unit and User filter)
  const targetStaffUsers = useMemo(() => {
    const userFilterLower = selectedUserFilter.toLowerCase();
    return allUsers.filter((u) => {
      if (u.status !== 'Aktif') return false;
      if (u.role !== 'user' && u.role !== 'kordinator') return false;
      if (selectedDivisionFilter !== 'Semua') {
        const uDiv = u.division || 'OB';
        if (uDiv !== selectedDivisionFilter) return false;
      }
      if (selectedUnitFilter !== 'Semua' && u.unit !== selectedUnitFilter && u.unit !== 'Semua Unit') return false;
      if (selectedUserFilter !== 'Semua') {
        if (u.id !== selectedUserFilter && !u.name.toLowerCase().includes(userFilterLower)) return false;
      }
      return true;
    });
  }, [allUsers, selectedDivisionFilter, selectedUnitFilter, selectedUserFilter]);

  const daySpan = useMemo(
    () =>
      Math.max(
        1,
        Math.round(
          (new Date(endDate || todayStr).getTime() - new Date(startDate || todayStr).getTime()) / (1000 * 60 * 60 * 24)
        ) + 1
      ),
    [startDate, endDate, todayStr]
  );

  const workdaySpan = useMemo(() => {
    if (dateFilterMode === 'today') {
      return StorageService.isDayOffToday(todayStr).isOff ? 0 : 1;
    }
    return countWorkdaysExcludingWeekend(startDate || todayStr, endDate || todayStr);
  }, [dateFilterMode, startDate, endDate, todayStr, holidayConfig]);

  // Chart 1 Specific: PRE-READINESS Dedicated Task Logs & Status Breakdown
  const {
    preReadinessFilteredLogs,
    prTepatWaktuCount,
    prTerlambatCount,
    prBelumDikerjakanCount,
    totalPrTerlambatDanBelum,
    prTotalCount,
    statusPieData,
  } = useMemo(() => {
    const userFilterLower = selectedUserFilter.toLowerCase();
    const prLogs = taskLogs.filter((log) => {
      const titleLower = log.taskTitle ? log.taskTitle.toLowerCase() : '';
      const isPreReadiness =
        log.timingType === 'pre_readiness' ||
        titleLower.includes('pagi') ||
        titleLower.includes('sebelum jam masuk') ||
        titleLower.includes('toilet pagi') ||
        titleLower.includes('pre-readiness');
      if (!isPreReadiness) return false;

      if (selectedDivisionFilter !== 'Semua') {
        const logDiv = log.division || 'OB';
        if (logDiv !== selectedDivisionFilter) return false;
      }

      const logDate = normalizeDateString(log.date) || normalizeDateString(log.timestamp);
      if (!isDateInFilter(logDate)) return false;

      if (selectedUnitFilter !== 'Semua' && log.unit !== selectedUnitFilter) {
        return false;
      }

      if (selectedUserFilter !== 'Semua') {
        const uNameLower = (log.userName || '').toLowerCase();
        const matchUser =
          log.userId === selectedUserFilter ||
          (uNameLower && (uNameLower.includes(userFilterLower) || userFilterLower.includes(uNameLower)));
        if (!matchUser) return false;
      }

      return true;
    });

    let tepatCount = 0;
    let telatCount = 0;
    for (const l of prLogs) {
      if (l.isLate || l.status === 'Terlambat') telatCount++;
      else if (l.status === 'Selesai') tepatCount++;
    }

    const activePrMasterTasks = masterTasks.filter(
      (m) =>
        isMasterTaskActive(m) &&
        (selectedDivisionFilter === 'Semua' || (m.division || 'OB') === selectedDivisionFilter) &&
        (m.timingType === 'pre_readiness' ||
          m.title.toLowerCase().includes('pagi') ||
          m.title.toLowerCase().includes('sebelum jam masuk') ||
          m.title.toLowerCase().includes('pre-readiness'))
    );

    const prDailyTarget = targetStaffUsers.reduce((sum, user) => {
      return sum + activePrMasterTasks.filter((m) => isTaskAssignedToUser(m, user)).length;
    }, 0);

    const factorDays = dateFilterMode === 'today' ? workdaySpan : dateFilterMode === 'all' ? 1 : Math.min(workdaySpan, 31);
    const expectedPrTarget = Math.max(prDailyTarget * factorDays, tepatCount + telatCount);
    const belumCount = Math.max(0, expectedPrTarget - (tepatCount + telatCount));
    const totalTelatDanBelum = telatCount + belumCount;
    const totalPr = tepatCount + totalTelatDanBelum;

    const pie = [
      { name: 'Tepat Waktu (< 09:00 WIB)', value: tepatCount, color: '#10B981' },
      { name: 'Terlambat / Belum Selesai (≥ 09:00 WIB)', value: totalTelatDanBelum, color: '#F59E0B' },
    ].filter((d) => d.value > 0);

    if (pie.length === 0 && totalPr > 0) {
      pie.push({ name: 'Tepat Waktu (< 09:00 WIB)', value: totalPr, color: '#10B981' });
    }

    return {
      preReadinessFilteredLogs: prLogs,
      prTepatWaktuCount: tepatCount,
      prTerlambatCount: telatCount,
      prBelumDikerjakanCount: belumCount,
      totalPrTerlambatDanBelum: totalTelatDanBelum,
      prTotalCount: totalPr,
      statusPieData: pie,
    };
  }, [taskLogs, masterTasks, targetStaffUsers, dateFilterMode, startDate, endDate, todayStr, workdaySpan, selectedDivisionFilter, selectedUnitFilter, selectedUserFilter]);

  // Calculate daily master tasks for filtered scope (strictly exclude Mingguan, Bulanan, & Job Bareng)
  const activeDailyMasterTasks = useMemo(
    () =>
      masterTasks.filter((m) => {
        const cat = (m.category || '').trim().toLowerCase();
        const id = (m.id || '').trim().toLowerCase();
        const isWeeklyOrMonthly =
          cat.includes('minggu') ||
          cat.includes('pekan') ||
          cat.includes('weekly') ||
          cat.includes('bulan') ||
          cat.includes('monthly') ||
          id.includes('wk-') ||
          id.includes('-wk') ||
          id.includes('mo-') ||
          id.includes('-mo');
        const isJob = cat.includes('job') || cat.includes('bareng');
        return !isWeeklyOrMonthly && !isJob && isMasterTaskActive(m);
      }),
    [masterTasks]
  );

  const dailyTasksAssignedCount = useMemo(
    () =>
      targetStaffUsers.reduce((sum, user) => {
        return sum + activeDailyMasterTasks.filter((m) => isTaskAssignedToUser(m, user)).length;
      }, 0),
    [targetStaffUsers, activeDailyMasterTasks]
  );

  const expectedTargetTasks =
    dateFilterMode === 'today'
      ? Math.max(dailyTasksAssignedCount * workdaySpan, totalCompleted, 1)
      : Math.max(dailyTasksAssignedCount * Math.min(workdaySpan, 31), totalCompleted, 1);

  // Chart Data 3: 15 SOP Criteria Breakdown Calculations (Evaluasi Kordinator)
  const filteredWeeklyScores = useMemo(() => {
    const userFilterLower = selectedUserFilter.toLowerCase();
    return weeklyScores.filter((w) => {
      const userObj = userLookupMaps.byId.get(w.userId) || userLookupMaps.byName.get(w.userName.toLowerCase());

      if (selectedDivisionFilter !== 'Semua') {
        const wDiv = w.division || userObj?.division || 'OB';
        if (wDiv !== selectedDivisionFilter) return false;
      }

      if (selectedUnitFilter !== 'Semua') {
        if (!userObj || (userObj.unit !== selectedUnitFilter && userObj.unit !== 'Semua Unit')) {
          return false;
        }
      }

      if (selectedUserFilter !== 'Semua') {
        if (w.userName.toLowerCase() !== userFilterLower && (!userObj || userObj.name.toLowerCase() !== userFilterLower)) {
          return false;
        }
      }

      const scoreDateStr = normalizeDateString(w.timestamp) || normalizeDateString(w.saturdayDate) || '';
      if (!isDateInFilter(scoreDateStr)) return false;

      return true;
    });
  }, [weeklyScores, userLookupMaps, selectedDivisionFilter, selectedUnitFilter, selectedUserFilter, dateFilterMode, startDate, endDate, todayStr]);

  // Average coordinator score across all staff in filtered division (1 - 4 scale)
  const avgKordScore = useMemo(() => {
    if (filteredWeeklyScores.length > 0) {
      return (filteredWeeklyScores.reduce((sum, item) => sum + item.score, 0) / filteredWeeklyScores.length).toFixed(1);
    }
    if (weeklyScores.length > 0) {
      return (weeklyScores.reduce((sum, item) => sum + item.score, 0) / weeklyScores.length).toFixed(1);
    }
    return '3.8';
  }, [filteredWeeklyScores, weeklyScores]);

  // Chart Data 2: Selesai vs Tidak Selesai (Donut / Pie Chart)
  const { targetTasksScope, incompleteTasksCount, completionPieData } = useMemo(() => {
    let scope = expectedTargetTasks;
    if (selectedUserFilter !== 'Semua') {
      const userObj =
        userLookupMaps.byId.get(selectedUserFilter) ||
        userLookupMaps.byName.get(selectedUserFilter.toLowerCase());
      const assignedToUser = userObj
        ? masterTasks.filter((t) => isMasterTaskActive(t) && isTaskAssignedToUser(t, userObj)).length
        : 5;
      const factor = dateFilterMode === 'today' ? workdaySpan : Math.min(workdaySpan, 31);
      scope = Math.max(assignedToUser * factor, totalCompletedInFilter, 1);
    } else if (selectedUnitFilter !== 'Semua') {
      const unitStaffCount = allUsers.filter(
        (u) => u.status === 'Aktif' && (u.role === 'user' || u.role === 'kordinator') && (u.unit === selectedUnitFilter || u.unit === 'Semua Unit')
      ).length;
      const factor = dateFilterMode === 'today' ? workdaySpan : Math.min(workdaySpan, 31);
      scope = Math.max(dailyTasksAssignedCount * factor, totalCompletedInFilter, unitStaffCount * Math.max(factor, 1));
    }

    const incomplete = Math.max(0, scope - totalCompletedInFilter);
    const pie = [
      { name: 'Selesai', value: totalCompletedInFilter, color: '#10B981' },
      { name: 'Tidak Selesai / Belum', value: incomplete, color: '#EF4444' },
    ].filter((d) => d.value > 0);

    if (pie.length === 0) {
      pie.push({ name: 'Selesai', value: Math.max(totalLogs, 1), color: '#10B981' });
    }

    return { targetTasksScope: scope, incompleteTasksCount: incomplete, completionPieData: pie };
  }, [expectedTargetTasks, selectedUserFilter, selectedUnitFilter, userLookupMaps, masterTasks, dateFilterMode, workdaySpan, totalCompletedInFilter, allUsers, dailyTasksAssignedCount, totalLogs]);

  const { sop15ChartData, overallAvgSopScore, sopMeetingTargetCount, sopNeedingAttentionCount } = useMemo(() => {
    const data = EVALUATION_CATEGORIES.map((cat, idx) => {
      const scoresForCat = filteredWeeklyScores
        .map((w) => w.categoryScores?.[cat])
        .filter((s): s is number => typeof s === 'number' && !isNaN(s));

      let avgScore = 3.8;
      if (scoresForCat.length > 0) {
        avgScore = Number((scoresForCat.reduce((sum, s) => sum + s, 0) / scoresForCat.length).toFixed(1));
      } else if (filteredWeeklyScores.length > 0) {
        avgScore = Number((filteredWeeklyScores.reduce((sum, w) => sum + w.score, 0) / filteredWeeklyScores.length).toFixed(1));
      }

      const shortName = cat.length > 20 ? `${cat.slice(0, 18)}...` : cat;
      const statusColor = avgScore >= 3.5 ? '#10B981' : avgScore >= 2.5 ? '#F59E0B' : '#EF4444';
      const statusText = avgScore >= 3.5 ? 'Sangat Baik' : avgScore >= 2.5 ? 'Cukup / Baik' : 'Perlu Evaluasi';

      return {
        id: idx + 1,
        category: cat,
        shortName: `${idx + 1}. ${shortName}`,
        score: avgScore,
        statusColor,
        statusText,
        evalCount: scoresForCat.length || (filteredWeeklyScores.length > 0 ? filteredWeeklyScores.length : 0),
      };
    });

    const overall = Number((data.reduce((sum, item) => sum + item.score, 0) / data.length).toFixed(2));
    return {
      sop15ChartData: data,
      overallAvgSopScore: overall,
      sopMeetingTargetCount: data.filter((item) => item.score >= 3.0).length,
      sopNeedingAttentionCount: data.filter((item) => item.score < 3.0).length,
    };
  }, [filteredWeeklyScores]);

  // Active Staff & Coordinator List
  const activeStaffList = useMemo(
    () =>
      allUsers.filter(
        (u) =>
          (u.role === 'user' || u.role === 'kordinator') &&
          u.status === 'Aktif' &&
          (selectedDivisionFilter === 'Semua' || (u.division || 'OB') === selectedDivisionFilter)
      ),
    [allUsers, selectedDivisionFilter]
  );

  // Incidental Tasks Filtered by Global Division, Unit, and Date Range
  const filteredIncidentalJobs = useMemo(
    () =>
      jobBarengList.filter((job) => {
        if (selectedDivisionFilter !== 'Semua') {
          const jDiv = job.division || 'OB';
          if (jDiv !== 'Semua' && jDiv !== selectedDivisionFilter) return false;
        }
        if (selectedUnitFilter !== 'Semua') {
          if (job.targetUnit !== 'Semua Unit' && job.targetUnit !== 'Semua' && job.targetUnit !== selectedUnitFilter) {
            return false;
          }
        }
        const jobDate = normalizeDateString(job.date) || normalizeDateString(job.createdAt);
        if (!isDateInFilter(jobDate)) return false;
        return true;
      }),
    [jobBarengList, selectedDivisionFilter, selectedUnitFilter, dateFilterMode, startDate, endDate, todayStr]
  );

  // Incidental stats for selected user from top global filter
  const {
    userIncidentalTasksList,
    userIncidentalTotalAssigned,
    userIncidentalJoinedCount,
    userIncidentalMissedCount,
    userIncidentalRate,
    userIncidentalPieData,
  } = useMemo(() => {
    const selectedUserObj =
      userLookupMaps.byId.get(selectedUserFilter) ||
      userLookupMaps.byName.get(selectedUserFilter.toLowerCase());

    const list = filteredIncidentalJobs
      .filter((job) => {
        if (selectedUserFilter === 'Semua') return true;
        if (!selectedUserObj) return true;
        if (job.assignmentType === 'specific') {
          return (
            job.assignedUserIds?.includes(selectedUserObj.id) ||
            job.assignedUserNames?.some((n) => n.toLowerCase() === selectedUserObj.name.toLowerCase()) ||
            false
          );
        }
        return (
          job.targetUnit === 'Semua Unit' ||
          job.targetUnit === 'Semua' ||
          job.targetUnit === selectedUserObj.unit ||
          selectedUserObj.unit === 'Semua Unit'
        );
      })
      .map((job) => {
        let isJoined = false;
        let isCompleted = false;
        if (selectedUserFilter === 'Semua') {
          isJoined = job.participantIds.length > 0;
          isCompleted = job.completedUserIds.length > 0;
        } else if (selectedUserObj) {
          isJoined = job.participantIds.includes(selectedUserObj.id);
          isCompleted = job.completedUserIds.includes(selectedUserObj.id);
        }
        return { job, isJoined, isCompleted };
      });

    const totalAssigned = Math.max(list.length, 1);
    const joinedCount = list.filter((t) => t.isJoined || t.isCompleted).length;
    const missedCount = Math.max(0, list.length - joinedCount);
    const rate = list.length > 0 ? Math.round((joinedCount / list.length) * 100) : 0;

    const pie = [
      { name: 'Ikut Serta / Selesai', value: joinedCount, color: '#10B981' },
      { name: 'Tidak Ikut / Lewat', value: missedCount, color: '#EF4444' },
    ].filter((d) => d.value > 0);
    if (pie.length === 0) {
      pie.push({ name: 'Belum Ada Tugas', value: 1, color: '#94A3B8' });
    }

    return {
      userIncidentalTasksList: list,
      userIncidentalTotalAssigned: totalAssigned,
      userIncidentalJoinedCount: joinedCount,
      userIncidentalMissedCount: missedCount,
      userIncidentalRate: rate,
      userIncidentalPieData: pie,
    };
  }, [filteredIncidentalJobs, selectedUserFilter, userLookupMaps]);

  // Job Bareng Detailed Statistics & Participation Breakdown
  const filteredJobBarengForStats = useMemo(
    () =>
      jobBarengList.filter((job) => {
        if (selectedDivisionFilter !== 'Semua') {
          const jDiv = job.division || 'OB';
          if (jDiv !== 'Semua' && jDiv !== selectedDivisionFilter) return false;
        }
        if (selectedUnitFilter !== 'Semua') {
          if (job.targetUnit !== 'Semua Unit' && job.targetUnit !== 'Semua' && job.targetUnit !== selectedUnitFilter) {
            return false;
          }
        }
        const jobDate = normalizeDateString(job.date) || normalizeDateString(job.createdAt);
        if (!isDateInFilter(jobDate)) return false;
        return true;
      }),
    [jobBarengList, selectedDivisionFilter, selectedUnitFilter, dateFilterMode, startDate, endDate, todayStr]
  );

  const jobBarengStats = useMemo(
    () =>
      filteredJobBarengForStats.map((job) => {
        const eligibleStaff = activeStaffList.filter((u) => {
          if (job.division && job.division !== 'Semua') {
            if ((u.division || 'OB') !== job.division) return false;
          }
          if (job.assignmentType === 'specific') {
            return (
              job.assignedUserIds?.includes(u.id) ||
              job.assignedUserNames?.some((n) => n.toLowerCase() === u.name.toLowerCase()) ||
              false
            );
          }
          return (
            job.targetUnit === 'Semua Unit' ||
            job.targetUnit === 'Semua' ||
            u.unit === job.targetUnit ||
            u.unit === 'Semua Unit'
          );
        });
        const targetCount = Math.max(1, eligibleStaff.length);
        const joinedCount = job.participantIds.length;
        const completedCount = job.completedUserIds.length;
        const participationRate = Math.min(100, Math.round((joinedCount / targetCount) * 100));
        const completionRate = Math.min(100, Math.round((completedCount / targetCount) * 100));
        const totalPointsAwarded = joinedCount * 5 + completedCount * 10;

        const joinedUsers = activeStaffList.filter((u) => job.participantIds.includes(u.id));
        const completedUsers = activeStaffList.filter((u) => job.completedUserIds.includes(u.id));
        const notJoinedUsers = eligibleStaff.filter((u) => !job.participantIds.includes(u.id));

        return {
          job,
          eligibleStaff,
          targetCount,
          joinedCount,
          completedCount,
          participationRate,
          completionRate,
          totalPointsAwarded,
          joinedUsers,
          completedUsers,
          notJoinedUsers,
        };
      }),
    [filteredJobBarengForStats, activeStaffList]
  );

  // Handle Create Job Bareng / Tugas Insidental
  const handleSaveJobBareng = (e: React.FormEvent) => {
    e.preventDefault();
    if (!jbTitle.trim()) return;

    const assignedStaffUsers = allUsers.filter((u) => jbSelectedUserIds.includes(u.id));

    const newJob: JobBareng = {
      id: `jb-${Date.now()}`,
      title: jbTitle.trim(),
      description: jbDescription.trim() || 'Pekerjaan insidental kebersihan bersama unit Facility Management.',
      date: todayStr,
      timeTarget: jbTime,
      targetUnit: jbUnit,
      targetArea: jbArea,
      createdBy: activeUser.id,
      createdByName: activeUser.name,
      status: 'Aktif',
      division: jbDivision,
      taskType: jbTaskType,
      incidentCategory: jbTaskType === 'insidental' ? jbIncidentCategory : undefined,
      assignmentType: jbAssignmentType,
      assignedUserIds: jbAssignmentType === 'specific' ? jbSelectedUserIds : undefined,
      assignedUserNames: jbAssignmentType === 'specific' ? assignedStaffUsers.map((u) => u.name) : undefined,
      participantIds: [],
      completedUserIds: [],
      createdAt: new Date().toISOString(),
    };

    onCreateJobBareng(newJob);
    setIsCreatingJob(false);
    setJbTitle('');
    setJbDescription('');
    setJbAssignmentType('all');
    setJbSelectedUserIds([]);
    setJbDivision('Semua');
    setJbTaskType('job_bareng');
    setJbIncidentCategory('Pohon Tumbang / Dahan Patah');
  };

  // Handle Add New User
  const handleSaveNewUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserName.trim() || !newUserUsername.trim()) return;

    const newUser: User = {
      id: `u-${Date.now()}`,
      name: newUserName.trim(),
      username: newUserUsername.trim(),
      password: 'password123',
      role: newUserRole,
      unit: newUserUnit,
      division: newUserDivision,
      assignedArea: newUserDivision === 'PLH' ? normalizePlhArea(newUserUnit || newUserAssignedArea) : (newUserUnit !== 'Semua Unit' ? `Unit ${newUserUnit}` : undefined),
      status: 'Aktif',
    };

    onAddUser(newUser);
    setIsAddingUser(false);
    setNewUserName('');
    setNewUserUsername('');
    setNewUserDivision('OB');
    setNewUserAssignedArea('Area Pos 1');
  };

  // Handle Save Master Task
  const handleSaveMasterTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;

    const instructionsArray = taskInstructionsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const cleanStandardPhoto = taskStandardPhotoUrl.trim() || undefined;

    if (editingTask) {
      const updated: MasterTask = {
        ...editingTask,
        title: taskTitle.trim(),
        category: taskCategory,
        timingType: taskTiming,
        unit: taskUnit,
        division: taskDivision,
        area: taskArea.trim(),
        assignee: taskAssignee.trim() || 'Semua Petugas',
        instructions: instructionsArray,
        photoRequired: taskPhotoRequired,
        standardPhotoUrl: cleanStandardPhoto,
        isActive: taskIsActive,
      };
      onUpdateMasterTask(updated);
      setEditingTask(null);
      setIsEditingTaskModal(false);
    } else {
      const newTask: MasterTask = {
        id: `mt-${Date.now()}`,
        title: taskTitle.trim(),
        category: taskCategory,
        timingType: taskTiming,
        unit: taskUnit,
        division: taskDivision,
        area: taskArea.trim(),
        assignee: taskAssignee.trim() || 'Semua Petugas',
        instructions: instructionsArray,
        photoRequired: taskPhotoRequired,
        standardPhotoUrl: cleanStandardPhoto,
        isActive: taskIsActive,
      };
      onAddMasterTask(newTask);
      setIsAddingTask(false);
    }

    setTaskTitle('');
    setTaskInstructionsText('');
    setTaskAssignee('Semua Petugas');
    setTaskDivision('OB');
    setTaskStandardPhotoUrl('');
    setTaskIsActive(true);
  };

  // Export CSV Helper
  const exportToCSV = () => {
    const headers = [
      'ID,Tanggal,Divisi,Staff,Role,Unit,Pekerjaan,Kategori,Status,Telat,Alasan Telat,Skor Kordinator,Inspektor Rekan',
    ];
    const rows = filteredTaskLogs.map((l) =>
      [
        l.id,
        l.date,
        l.division || 'OB',
        `"${l.userName}"`,
        l.userRole,
        `"${l.unit}"`,
        `"${l.taskTitle}"`,
        l.category,
        l.status,
        l.isLate ? 'Ya' : 'Tidak',
        `"${l.lateReason || ''}"`,
        l.kordinatorScore || '',
        `"${l.peerInspectorName || ''}"`,
      ].join(',')
    );

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers, ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Rekap_Tugas_FM_Lazuardi_${todayStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Calculate Missed Tasks (Pekerjaan Yang Tidak Dikerjakan) ONLY when rekap_tugas tab is active, with O(N) indexing
  const isSelectedDateDayOff = StorageService.isDayOffToday(startDate);

  const missedTasksSummary = useMemo(() => {
    if (adminTab !== 'rekap_tugas') return [];

    const staffUsers = allUsers.filter(
      (u) =>
        (u.role === 'user' || u.role === 'kordinator') &&
        u.status === 'Aktif' &&
        (selectedDivisionFilter === 'Semua' || (u.division || 'OB') === selectedDivisionFilter)
    );

    // Single pass index of submitted taskIds for startDate by userId and lowercased userName
    const submittedByUserId = new Map<string, Set<string>>();
    const submittedByUserName = new Map<string, Set<string>>();
    for (const l of taskLogs) {
      if (l.status !== 'Selesai' && l.status !== 'Terlambat') continue;
      if (l.date !== startDate && !l.timestamp?.startsWith(startDate)) continue;
      if (l.userId) {
        let s = submittedByUserId.get(l.userId);
        if (!s) {
          s = new Set<string>();
          submittedByUserId.set(l.userId, s);
        }
        s.add(l.taskId);
      }
      if (l.userName) {
        const lowerName = l.userName.toLowerCase();
        let s = submittedByUserName.get(lowerName);
        if (!s) {
          s = new Set<string>();
          submittedByUserName.set(lowerName, s);
        }
        s.add(l.taskId);
      }
    }

    return staffUsers.map((user) => {
      const userMasterDaily = activeDailyMasterTasks.filter((m) => isTaskAssignedToUser(m, user));

      const userDinasOnDate = dinasRequests.find(
        (d) =>
          (d.userId === user.id || d.userName === user.name) &&
          (d.date === startDate || d.date?.startsWith(startDate)) &&
          (d.status === 'Disetujui' || d.status === 'Pending')
      );
      const isUserOnDinas = !!userDinasOnDate;

      const userSubmittedTaskIds = new Set<string>([
        ...(submittedByUserId.get(user.id) || []),
        ...(submittedByUserName.get(user.name.toLowerCase()) || []),
      ]);

      const missedList =
        isUserOnDinas || isSelectedDateDayOff.isOff
          ? []
          : userMasterDaily.filter((m) => !userSubmittedTaskIds.has(m.id));

      const totalAssigned = isSelectedDateDayOff.isOff ? 0 : userMasterDaily.length;
      const completedCount = userSubmittedTaskIds.size;
      const missedCount =
        isSelectedDateDayOff.isOff || isUserOnDinas
          ? 0
          : Math.max(0, totalAssigned - completedCount);

      let complianceRate = 100;
      if (isUserOnDinas || isSelectedDateDayOff.isOff) {
        complianceRate = 100;
      } else if (totalAssigned > 0) {
        complianceRate = Math.min(100, Math.round((completedCount / totalAssigned) * 100));
      } else {
        complianceRate = completedCount > 0 ? 100 : 0;
      }

      return {
        user,
        totalAssigned,
        completedCount,
        missedCount,
        missedTasks: missedList,
        isDinas: isUserOnDinas,
        dinasInfo: userDinasOnDate,
        complianceRate,
      };
    });
  }, [adminTab, allUsers, selectedDivisionFilter, activeDailyMasterTasks, dinasRequests, taskLogs, startDate, isSelectedDateDayOff]);

  const evalWeeklyScoresList = useMemo(
    () =>
      weeklyScores.filter((w) => {
        const u = userLookupMaps.byId.get(w.userId);
        if (isKepalaUnit) return u?.unit === activeUser.unit || w.unit === activeUser.unit;
        return u?.division !== 'PLH';
      }),
    [weeklyScores, userLookupMaps, isKepalaUnit, activeUser.unit]
  );

  const filteredMasterTasksList = useMemo(() => {
    const filterAss = taskAssigneeFilter.trim().toLowerCase();
    return masterTasks.filter((t) => {
      if (masterTaskDivisionFilter !== 'Semua' && (t.division || 'OB') !== masterTaskDivisionFilter) {
        return false;
      }
      if (selectedUnitFilter !== 'Semua' && t.unit !== selectedUnitFilter && t.unit !== 'Semua Unit') {
        return false;
      }
      if (taskAssigneeFilter !== 'Semua') {
        const tAss = (t.assignee || 'Semua Petugas').trim().toLowerCase();
        if (filterAss === 'semua petugas') {
          if (tAss !== 'semua petugas' && tAss !== '') return false;
        } else {
          if (!tAss.includes(filterAss) && !filterAss.includes(tAss)) return false;
        }
      }
      return true;
    });
  }, [masterTasks, masterTaskDivisionFilter, selectedUnitFilter, taskAssigneeFilter]);

  // Holiday Configuration Handlers
  const handleToggleHolidayToday = () => {
    const updated: HolidayConfig = {
      ...holidayConfig,
      isHolidayToday: !holidayConfig.isHolidayToday,
    };
    setHolidayConfig(updated);
    StorageService.saveHolidayConfig(updated);
    setHolidaySaveStatus(
      updated.isHolidayToday
        ? 'Status: Hari Ini Ditetapkan Sebagai LIBUR / OFF'
        : 'Status: Hari Ini Ditetapkan Sebagai HARI KERJA AKTIF'
    );
    setTimeout(() => setHolidaySaveStatus(null), 3500);
  };

  const handleUpdateHolidayReason = (reason: string) => {
    const updated: HolidayConfig = {
      ...holidayConfig,
      holidayReason: reason,
    };
    setHolidayConfig(updated);
    StorageService.saveHolidayConfig(updated);
  };

  const handleToggleWeekendOff = () => {
    const updated: HolidayConfig = {
      ...holidayConfig,
      autoWeekendOff: !holidayConfig.autoWeekendOff,
    };
    setHolidayConfig(updated);
    StorageService.saveHolidayConfig(updated);
    setHolidaySaveStatus(
      updated.autoWeekendOff
        ? 'Sabtu & Minggu otomatis non-aktifkan tugas harian.'
        : 'Sabtu & Minggu tetap aktifkan tugas harian.'
    );
    setTimeout(() => setHolidaySaveStatus(null), 3500);
  };

  const handleAddDisabledDate = () => {
    if (!newHolidayDate) return;
    if (holidayConfig.disabledDates.includes(newHolidayDate)) return;
    const updated: HolidayConfig = {
      ...holidayConfig,
      disabledDates: [...holidayConfig.disabledDates, newHolidayDate].sort(),
    };
    setHolidayConfig(updated);
    StorageService.saveHolidayConfig(updated);
    setNewHolidayDate('');
    setHolidaySaveStatus(`Tanggal ${newHolidayDate} berhasil ditambahkan ke kalender libur.`);
    setTimeout(() => setHolidaySaveStatus(null), 3500);
  };

  const handleRemoveDisabledDate = (dateStr: string) => {
    const updated: HolidayConfig = {
      ...holidayConfig,
      disabledDates: holidayConfig.disabledDates.filter((d) => d !== dateStr),
    };
    setHolidayConfig(updated);
    StorageService.saveHolidayConfig(updated);
  };

  // Google Apps Script Handlers
  const handleCopyScript = () => {
    navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_CODE);
    setCopiedScript(true);
    setTimeout(() => setCopiedScript(false), 4000);
  };

  const handleSaveWebAppUrl = () => {
    const updatedSync: SyncConfig = {
      ...syncConfig,
      webAppUrl: webAppUrlInput.trim(),
    };
    StorageService.saveSyncConfig(updatedSync);
    setWebAppUrlSaved(true);
    setTimeout(() => setWebAppUrlSaved(false), 3000);
  };

  return (
    <div className="space-y-5 pb-24">
      {/* Top Header Controls */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className={`px-2.5 py-0.5 rounded-md text-white text-[11px] font-bold uppercase tracking-wider ${
              isKepalaUnit ? 'bg-indigo-900' : 'bg-slate-900'
            }`}>
              {isKepalaUnit ? `Portal Monitoring Kepala Unit ${activeUser.unit}` : 'Facility Management Dashboard'}
            </span>
            <span className="text-xs text-slate-500 font-medium">Lazuardi GCS</span>
          </div>
          <h2 className="text-lg sm:text-xl font-black text-slate-900 mt-1 tracking-tight">
            {isKepalaUnit ? `Monitoring Kinerja Fasilitas & Pekerjaan OB Unit ${activeUser.unit}` : 'Pusat Kontrol & Rekap Pekerjaan OB/OG'}
          </h2>
          <p className="text-xs text-slate-500">
            {isKepalaUnit
              ? `Pantau kesiapan fasilitas, log foto tugas kebersihan, dan kedisiplinan staf OB di unit ${activeUser.unit}.`
              : 'Monitoring diagram pekerjaan harian/mingguan/bulanan, evaluasi kordinator, dan kelola rotasi unit.'}
          </p>
        </div>

        {/* Sync Status Button & Export */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => openAdminPdfModal()}
            className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
            title="Pilih bagian laporan PDF (Work Order, Job Bareng, Rata-rata Nilai Kordinator, dll)"
          >
            <Printer className="w-3.5 h-3.5 text-emerald-200" />
            <span>Pilih & Unduh PDF</span>
          </button>
          <button
            onClick={exportToCSV}
            className="px-3.5 py-2 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer border border-slate-200"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>Ekspor CSV</span>
          </button>
          <button
            onClick={onTriggerSync}
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
            <span>Sinkronisasi Google Sheet</span>
          </button>
        </div>
      </div>

      {/* Admin Sub-Tabs Navigation */}
      <div className="flex items-center gap-1.5 p-1.5 bg-slate-200/60 rounded-2xl text-xs font-semibold overflow-x-auto">
        <button
          onClick={() => setAdminTab('analytics')}
          className={`py-2 px-3.5 rounded-xl transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
            adminTab === 'analytics'
              ? 'bg-slate-900 text-white shadow-xs font-bold'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
          }`}
        >
          <BarChartIcon className="w-3.5 h-3.5 text-sky-400" />
          <span>Diagram & Analitik</span>
        </button>

        <button
          onClick={() => setAdminTab('rekap_tugas')}
          className={`py-2 px-3.5 rounded-xl transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
            adminTab === 'rekap_tugas'
              ? 'bg-slate-900 text-white shadow-xs font-bold'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          <span>Rekap Log Tugas ({totalLogs})</span>
        </button>

        <button
          onClick={() => setAdminTab('job_bareng')}
          className={`py-2 px-3.5 rounded-xl transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
            adminTab === 'job_bareng'
              ? 'bg-slate-900 text-white shadow-xs font-bold'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          <span>Job Bareng ({jobBarengList.length})</span>
        </button>

        <button
          onClick={() => setAdminTab('dinas_luar')}
          className={`py-2 px-3.5 rounded-xl transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
            adminTab === 'dinas_luar'
              ? 'bg-slate-900 text-white shadow-xs font-bold'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
          }`}
        >
          <Plane className="w-3.5 h-3.5 text-sky-400" />
          <span>Persetujuan Dinas ({dinasRequests.filter((d) => d.status === 'Pending').length})</span>
        </button>

        <button
          onClick={() => setAdminTab('evaluasi_unit')}
          className={`py-2 px-3.5 rounded-xl transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
            adminTab === 'evaluasi_unit'
              ? 'bg-indigo-700 text-white shadow-xs font-bold'
              : 'text-indigo-900 hover:text-indigo-950 hover:bg-indigo-50 font-semibold'
          }`}
        >
          <Award className="w-3.5 h-3.5 text-amber-300" />
          <span>
            {isKepalaUnit ? `Penilaian OB Unit (${activeUser.unit})` : 'Penilaian OB Unit & Akumulasi'}
          </span>
        </button>

        <button
          onClick={() => setAdminTab('inisiatif_diagram')}
          className={`py-2 px-3.5 rounded-xl transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
            adminTab === 'inisiatif_diagram'
              ? 'bg-emerald-700 text-white shadow-xs font-bold'
              : 'text-emerald-800 hover:text-emerald-950 hover:bg-emerald-50 font-semibold'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-300" />
          <span>Diagram Inisiatif Tim</span>
        </button>

        {!isKepalaUnit && (
          <>
            <button
              onClick={() => setAdminTab('manajemen_user')}
              className={`py-2 px-3.5 rounded-xl transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                adminTab === 'manajemen_user'
                  ? 'bg-slate-900 text-white shadow-xs font-bold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
              }`}
            >
              <Users className="w-3.5 h-3.5 text-slate-300" />
              <span>Rotasi Unit & User ({allUsers.length})</span>
            </button>

            <button
              onClick={() => setAdminTab('master_task')}
              className={`py-2 px-3.5 rounded-xl transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                adminTab === 'master_task'
                  ? 'bg-slate-900 text-white shadow-xs font-bold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
              }`}
            >
              <Building2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Master Standar Kebersihan ({masterTasks.length})</span>
            </button>
          </>
        )}

        {!isKepalaUnit && (
          <>
            <button
              onClick={() => setAdminTab('hari_libur')}
              className={`py-2 px-3.5 rounded-xl transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                adminTab === 'hari_libur'
                  ? 'bg-slate-900 text-white shadow-xs font-bold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
              }`}
            >
              <Coffee className="w-3.5 h-3.5 text-amber-400" />
              <span>Hari Libur & Kalender</span>
            </button>

            <button
              onClick={() => setAdminTab('google_sync')}
              className={`py-2 px-3.5 rounded-xl transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                adminTab === 'google_sync'
                  ? 'bg-slate-900 text-white shadow-xs font-bold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
              <span>Google Sheet 2-Arah</span>
            </button>

            <button
              onClick={() => setAdminTab('pohon_masjid')}
              className={`py-2 px-3.5 rounded-xl transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                adminTab === 'pohon_masjid'
                  ? 'bg-emerald-800 text-white shadow-xs font-bold'
                  : 'text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50'
              }`}
            >
              <TreePine className="w-3.5 h-3.5 text-emerald-400" />
              <span>Pohon & Rolling Masjid (PLH)</span>
            </button>
          </>
        )}
      </div>

      {/* UNIFIED SINGLE GLOBAL FILTER BAR FOR ADMIN */}
      {(adminTab === 'analytics' || adminTab === 'rekap_tugas' || adminTab === 'job_bareng' || adminTab === 'dinas_luar') && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Division Toggle Pills */}
            {!isKepalaUnit ? (
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setSelectedDivisionFilter('Semua')}
                  className={`px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer ${
                    selectedDivisionFilter === 'Semua'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                  }`}
                >
                  Semua Divisi
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDivisionFilter('OB')}
                  className={`px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer flex items-center gap-1.5 ${
                    selectedDivisionFilter === 'OB'
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-sky-700 hover:bg-white/60'
                  }`}
                >
                  <span>🧹</span>
                  <span>Divisi OB</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDivisionFilter('PLH')}
                  className={`px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer flex items-center gap-1.5 ${
                    selectedDivisionFilter === 'PLH'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-emerald-700 hover:bg-white/60'
                  }`}
                >
                  <span>🌿</span>
                  <span>Divisi PLH</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 bg-indigo-50 border border-indigo-200 px-3 py-1.5 rounded-xl text-xs font-bold text-indigo-900 shadow-2xs">
                <span>🏛️</span>
                <span>Divisi OB - Monitoring Unit: {activeUser.unit}</span>
              </div>
            )}

            {/* Unit & User Selectors */}
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-slate-700">Unit:</span>
                {isKepalaUnit ? (
                  <span className="px-3 py-1.5 rounded-xl border border-indigo-300 bg-indigo-50 text-indigo-900 font-extrabold text-xs flex items-center gap-1.5 shadow-2xs">
                    <span>🏛️</span>
                    <span>{activeUser.unit}</span>
                    <span className="text-[10px] text-indigo-600 font-normal">(Terkunci Khusus Unit Anda)</span>
                  </span>
                ) : (
                  <select
                    value={selectedUnitFilter}
                    onChange={(e) => setSelectedUnitFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-medium focus:ring-2 focus:ring-sky-500 cursor-pointer"
                  >
                    <option value="Semua">Semua Unit</option>
                    <option value="TK">TK</option>
                    <option value="SD">SD</option>
                    <option value="SMP">SMP</option>
                    <option value="Pelangi Direktorat">Pelangi Direktorat</option>
                    <option value="Ar Razi">Ar Razi</option>
                    <option value="Khaldun">Khaldun</option>
                  </select>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <span className="font-bold text-slate-700 flex items-center gap-1">
                  <Users className="w-3.5 h-3.5 text-slate-500" /> Petugas:
                </span>
                <select
                  value={selectedUserFilter}
                  onChange={(e) => setSelectedUserFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-medium focus:ring-2 focus:ring-sky-500 max-w-[200px] truncate cursor-pointer"
                >
                  <option value="Semua">Semua Petugas & Kordinator</option>
                  {allUsers
                    .filter((u) => u.status === 'Aktif' && (u.role === 'user' || u.role === 'kordinator'))
                    .filter((u) => selectedDivisionFilter === 'Semua' || (u.division || 'OB') === selectedDivisionFilter)
                    .filter(
                      (u) =>
                        selectedUnitFilter === 'Semua' ||
                        u.unit === selectedUnitFilter ||
                        u.unit === 'Semua Unit'
                    )
                    .map((u) => (
                      <option key={u.id} value={u.name}>
                        {u.name} ({u.division || 'OB'} - {u.role === 'kordinator' ? 'Kordinator' : u.unit})
                      </option>
                    ))}
                </select>
              </div>
            </div>
          </div>

          {/* Date Ranges Presets & Custom Period */}
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-slate-700 flex items-center gap-1 mr-1">
                <Calendar className="w-3.5 h-3.5 text-slate-500" /> Rentang Waktu:
              </span>
              <button
                type="button"
                onClick={() => {
                  setDateFilterMode('today');
                  setStartDate(todayStr);
                  setEndDate(todayStr);
                }}
                className={`px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer ${
                  dateFilterMode === 'today'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => {
                  setDateFilterMode('week');
                  const mon = getMondayOfWeek(todayStr);
                  const sun = getSundayOfWeek(mon);
                  setStartDate(mon);
                  setEndDate(sun);
                  triggerBackgroundFullHistoryPull(mon);
                }}
                className={`px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer ${
                  dateFilterMode === 'week'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
                title="Senin sampai Minggu (akhir minggu)"
              >
                Minggu Ini (Sen–Min)
              </button>
              <button
                type="button"
                onClick={() => {
                  setDateFilterMode('7days');
                  const d = new Date();
                  d.setDate(d.getDate() - 6);
                  setStartDate(getJakartaDateString(d));
                  setEndDate(todayStr);
                }}
                className={`px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer ${
                  dateFilterMode === '7days'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                7 Hari Terakhir
              </button>
              <button
                type="button"
                onClick={() => {
                  setDateFilterMode('month');
                  const bounds = getMonthStartAndEnd(todayStr);
                  setStartDate(bounds.startDate);
                  setEndDate(bounds.endDate);
                  triggerBackgroundFullHistoryPull(bounds.startDate);
                }}
                className={`px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer ${
                  dateFilterMode === 'month'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
                title="Tanggal 1 sampai akhir bulan sebelum ganti bulan"
              >
                Bulan Ini
              </button>
              <button
                type="button"
                onClick={() => {
                  setDateFilterMode('all');
                  setStartDate('');
                  setEndDate('');
                  triggerBackgroundFullHistoryPull();
                }}
                className={`px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer ${
                  dateFilterMode === 'all'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Semua Waktu
              </button>
            </div>

            {/* Date Picker Custom inputs: Periode Tanggal - Kapan */}
            <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border transition ${
              dateFilterMode === 'custom'
                ? 'border-indigo-400 bg-indigo-50/40 ring-2 ring-indigo-200'
                : 'border-slate-200 bg-slate-50/70'
            }`}>
              <span className="font-bold text-slate-700">Periode:</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setDateFilterMode('custom');
                  setStartDate(e.target.value);
                  triggerBackgroundFullHistoryPull(e.target.value);
                }}
                className="px-2 py-1 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                title="Pilih tanggal mulai"
              />
              <span className="text-slate-400 font-bold">s/d</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setDateFilterMode('custom');
                  setEndDate(e.target.value);
                }}
                className="px-2 py-1 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                title="Kapan (tanggal akhir)"
              />
              {dateFilterMode === 'custom' && (
                <span className="text-[10px] font-bold text-indigo-700 uppercase bg-indigo-100 px-1.5 py-0.5 rounded">
                  Kustom
                </span>
              )}
            </div>

            {/* Action Download PDF Kustom Admin */}
            <button
              type="button"
              onClick={() => openAdminPdfModal()}
              className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs text-xs whitespace-nowrap"
              title="Pilih isi laporan (Work Order, Job Bareng, Nilai Kordinator, dll) & periode sebelum mengunduh PDF"
            >
              <Printer className="w-3.5 h-3.5 text-emerald-400" />
              <span>📄 Pilih & Cetak PDF</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: DIAGRAM & ANALITIK */}
      {adminTab === 'analytics' && (
        <div className="space-y-5 animate-in fade-in duration-150">
          {/* Top KPI Metric Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Total Pekerjaan Terinput
              </span>
              <div className="flex items-baseline justify-between mt-1">
                <span className="text-2xl font-black text-slate-900">{totalLogs}</span>
                <span className="text-xs font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">
                  {completedLogs} Tepat Waktu
                </span>
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 flex items-center justify-between">
                <span>Target: <strong>{expectedTargetTasks}</strong> tugas</span>
                <span className="font-semibold text-slate-700">
                  {totalLogs > 0 ? Math.round((totalLogs / expectedTargetTasks) * 100) : 0}% terinput
                </span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Terlambat Pre-Readiness
              </span>
              <div className="flex items-baseline justify-between mt-1">
                <span className="text-2xl font-black text-amber-600">{totalPrTerlambatDanBelum}</span>
                <span className="text-xs font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">
                  {prBelumDikerjakanCount > 0 ? `${prBelumDikerjakanCount} Belum` : 'Wajib Alasan'}
                </span>
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500">
                <span>Total selesai: <strong>{totalCompleted}</strong> tugas</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Partisipasi Insidental
              </span>
              <div className="flex items-baseline justify-between mt-1">
                <span className="text-2xl font-black text-amber-600">{userIncidentalRate}%</span>
                <span className="text-xs font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">
                  {userIncidentalJoinedCount}/{userIncidentalTotalAssigned} Ikut
                </span>
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500">
                <span>{filteredIncidentalJobs.length} Tugas Insidental Terjadwal</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Rata-rata Nilai Kordinator
              </span>
              <div className="flex items-baseline justify-between mt-1">
                <span className="text-2xl font-black text-indigo-600">⭐ {avgKordScore}</span>
                <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full">
                  Skala 1-4
                </span>
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500">
                <span>Evaluasi 15 Standar Kebersihan</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Staff & Kordinator Aktif
              </span>
              <div className="flex items-baseline justify-between mt-1">
                <span className="text-2xl font-black text-slate-900">
                  {activeStaffList.length}
                </span>
                <span className="text-xs font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">
                  {dinasRequests.filter((d) => d.status === 'Disetujui' && d.date === startDate).length} Dinas Luar
                </span>
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500">
                <span>{selectedDivisionFilter === 'Semua' ? '6 Unit Fasilitas Terpadu' : `Divisi ${selectedDivisionFilter}`}</span>
              </div>
            </div>
          </div>

          {/* Interactive Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Chart 1: Pre-Readiness On-Time vs Late Breakdown (Donut Chart) */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                    <PieChartIcon className="w-4 h-4 text-emerald-600" />
                    Distribusi Pre-Readiness: Tepat Waktu vs Terlambat
                  </h3>
                  <p className="text-xs text-slate-500">
                    Monitoring kepatuhan tugas Pre-Readiness pagi (sebelum 09:00 WIB) sesuai filter aktif.
                  </p>
                </div>
              </div>

              <div className="h-64 w-full my-3">
                {statusPieData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={statusPieData}
                        cx="50%"
                        cy="50%"
                        innerRadius={55}
                        outerRadius={85}
                        paddingAngle={4}
                        dataKey="value"
                        isAnimationActive={false}
                      >
                        {statusPieData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend verticalAlign="bottom" height={36} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex items-center justify-center h-full text-xs text-slate-400">
                    Tidak ada data tugas pre-readiness untuk filter ini.
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span className="flex items-center gap-1.5 font-semibold text-emerald-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                  Tepat Waktu: {prTepatWaktuCount} ({prTotalCount > 0 ? Math.round((prTepatWaktuCount / prTotalCount) * 100) : 0}%)
                </span>
                <span className="flex items-center gap-1.5 font-semibold text-amber-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                  Terlambat & Belum: {totalPrTerlambatDanBelum} {prBelumDikerjakanCount > 0 ? `(${prTerlambatCount} telat, ${prBelumDikerjakanCount} belum)` : ''} ({prTotalCount > 0 ? Math.round((totalPrTerlambatDanBelum / prTotalCount) * 100) : 0}%)
                </span>
              </div>
            </div>

            {/* Chart 2: Performa Selesai vs Tidak Selesai (Diagram Bulat / Donut Chart) */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                    <PieChartIcon className="w-4 h-4 text-sky-600" />
                    Performa Selesai vs Tidak Selesai
                  </h3>
                  <p className="text-xs text-slate-500">
                    {selectedUserFilter !== 'Semua'
                      ? `Filter Petugas: ${selectedUserFilter}`
                      : selectedUnitFilter !== 'Semua'
                      ? `Filter Unit: ${selectedUnitFilter}`
                      : 'Akumulasi seluruh target tugas unit Lazuardi GCS'}
                  </p>
                </div>
              </div>

              <div className="h-64 w-full my-3">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={completionPieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={55}
                      outerRadius={85}
                      paddingAngle={4}
                      dataKey="value"
                      isAnimationActive={false}
                    >
                      {completionPieData.map((entry, index) => (
                        <Cell key={`comp-cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend verticalAlign="bottom" height={36} />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                <span className="flex items-center gap-1.5 font-semibold text-emerald-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                  Selesai: {totalCompletedInFilter} ({expectedTargetTasks > 0 ? Math.round((totalCompletedInFilter / targetTasksScope) * 100) : 0}%)
                </span>
                <span className="flex items-center gap-1.5 font-semibold text-rose-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                  Tidak Selesai: {incompleteTasksCount}
                </span>
              </div>
            </div>

            {/* Section 3: Penjabaran Nilai 15 Standar Kebersihan (Evaluasi Kordinator) */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs lg:col-span-2 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
                    <ClipboardCheck className="w-5 h-5 text-indigo-600" />
                    Penjabaran Nilai 15 Standar Kebersihan (Evaluasi Kordinator)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Rekapitulasi nilai rata-rata 15 standar kebersihan (Skala 1.0 - 4.0: 1=Kurang, 2=Cukup, 3=Baik, 4=Sangat Baik) mengikuti filter global di atas.
                  </p>
                </div>

                {/* KPI Badges */}
                <div className="flex items-center gap-2 flex-wrap text-xs">
                  <span className="px-2.5 py-1 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg font-black">
                    ⭐ Rata-rata: {overallAvgSopScore} / 4.0
                  </span>
                  <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg font-bold">
                    ✓ {sopMeetingTargetCount}/15 Sesuai Target (≥3.0)
                  </span>
                  {sopNeedingAttentionCount > 0 && (
                    <span className="px-2.5 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded-lg font-bold">
                      ⚠ {sopNeedingAttentionCount} Perlu Perbaikan
                    </span>
                  )}
                  <span className="text-slate-400 font-semibold">
                    ({filteredWeeklyScores.length} Evaluasi)
                  </span>
                </div>
              </div>

              {/* 15 SOP Grid Cards Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 pt-1">
                {sop15ChartData.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl border border-slate-200/90 bg-white hover:border-indigo-300 hover:shadow-sm transition space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-1">
                      <span className="font-bold text-slate-800 line-clamp-1" title={item.category}>
                        {idx + 1}. {item.category}
                      </span>
                      <span
                        className="px-1.5 py-0.5 rounded font-black text-[10px] shrink-0"
                        style={{
                          backgroundColor: `${item.statusColor}18`,
                          color: item.statusColor,
                        }}
                      >
                        ⭐ {item.score}
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden border border-slate-200/60">
                      <div
                        className="h-2 rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.min(100, Math.max(5, (item.score / 4) * 100))}%`,
                          backgroundColor: item.statusColor,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10px]">
                      <span
                        className="font-bold px-1.5 py-0.5 rounded"
                        style={{
                          backgroundColor: `${item.statusColor}15`,
                          color: item.statusColor,
                        }}
                      >
                        {item.statusText}
                      </span>
                      <span className="text-slate-400 font-medium">
                        {item.evalCount} evaluasi
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* ==================================================================================== */}
          {/* SECTION: LAPORAN & DIAGRAM PARTISIPASI TUGAS INSIDENTAL PER PETUGAS                 */}
          {/* ==================================================================================== */}
          <div className="bg-gradient-to-br from-amber-500/5 via-white to-orange-500/5 border border-amber-200/80 rounded-2xl p-5 sm:p-6 shadow-xs space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-amber-200/60 pb-4">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-gradient-to-br from-amber-500 to-orange-500 text-white rounded-2xl shadow-xs">
                  <Sparkles className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-bold text-base sm:text-lg text-slate-900 flex items-center gap-2">
                    <span>Laporan & Diagram Keikutsertaan Tugas Insidental</span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-black border border-amber-200">
                      Insidental FM
                    </span>
                  </h3>
                  <p className="text-xs text-slate-600">
                    Statistik kehadiran dan kepatuhan penyelesaian tugas insidental per petugas atau seluruh unit.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 self-stretch sm:self-auto justify-between sm:justify-end">
                <button
                  onClick={() => {
                    setIsCreatingJob(true);
                  }}
                  className="px-3.5 py-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white rounded-xl font-bold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>+ Buat Tugas Insidental Baru</span>
                </button>
              </div>
            </div>

            {/* Global Filter Info Strip */}
            <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl px-4 py-2.5 shadow-2xs flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 flex-wrap font-semibold text-slate-700">
                <span className="text-amber-700 font-bold flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" /> Filter Terhubung:
                </span>
                <span className="bg-white px-2.5 py-0.5 rounded-lg border border-amber-200 text-slate-800 font-bold">
                  Divisi: {selectedDivisionFilter}
                </span>
                <span className="bg-white px-2.5 py-0.5 rounded-lg border border-amber-200 text-slate-800 font-bold">
                  Unit: {selectedUnitFilter}
                </span>
                <span className="bg-white px-2.5 py-0.5 rounded-lg border border-amber-200 text-slate-800 font-bold">
                  Petugas: {selectedUserFilter}
                </span>
                <span className="bg-white px-2.5 py-0.5 rounded-lg border border-amber-200 text-slate-800 font-bold">
                  Rentang: {dateFilterMode === 'today' ? 'Hari Ini' : dateFilterMode === 'week' ? 'Minggu Ini (Sen–Min)' : dateFilterMode === '7days' ? '7 Hari Terakhir' : dateFilterMode === 'month' ? 'Bulan Ini (s/d Akhir Bulan)' : dateFilterMode === 'all' ? 'Semua Waktu' : `${startDate} s/d ${endDate}`}
                </span>
              </div>

              <span className="text-[11px] font-bold text-amber-800 bg-amber-100/80 px-2.5 py-1 rounded-lg">
                {filteredIncidentalJobs.length} Tugas Insidental Terpilih
              </span>
            </div>

            {/* Visual Donut Chart & Participation Stats Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              {/* Diagram Bulat (Donut Chart) Keikutsertaan Tugas Insidental */}
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <h4 className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                      <PieChartIcon className="w-4 h-4 text-amber-500" />
                      Rasio Partisipasi Insidental
                    </h4>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        userIncidentalRate >= 80
                          ? 'bg-emerald-100 text-emerald-800'
                          : userIncidentalRate >= 50
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {userIncidentalRate}% Keikutsertaan
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {selectedUserFilter !== 'Semua'
                      ? `Tingkat keaktifan ${selectedUserFilter} pada tugas insidental yang ditugaskan kepadanya.`
                      : 'Rata-rata keikutsertaan seluruh petugas pada tugas insidental.'}
                  </p>
                </div>

                <div className="h-56 w-full my-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={userIncidentalPieData}
                        cx="50%"
                        cy="50%"
                        innerRadius={50}
                        outerRadius={80}
                        paddingAngle={4}
                        dataKey="value"
                        isAnimationActive={false}
                      >
                        {userIncidentalPieData.map((entry, index) => (
                          <Cell key={`inc-pie-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend verticalAlign="bottom" height={36} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="font-bold text-emerald-700">
                    ✓ Ikut Serta: {userIncidentalJoinedCount}
                  </span>
                  <span className="font-bold text-rose-600">
                    ✗ Tidak Ikut: {userIncidentalMissedCount}
                  </span>
                </div>
              </div>

              {/* Stat Cards & Task List */}
              <div className="lg:col-span-7 space-y-4">
                {/* Metric Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Total Ditugaskan</span>
                    <span className="text-2xl font-black text-slate-900 block mt-1">
                      {userIncidentalTotalAssigned}
                    </span>
                    <span className="text-[10px] text-slate-500">Tugas Terjadwal</span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs">
                    <span className="text-[10px] font-bold text-emerald-600 uppercase block">Ikut Serta</span>
                    <span className="text-2xl font-black text-emerald-600 block mt-1">
                      {userIncidentalJoinedCount}
                    </span>
                    <span className="text-[10px] text-emerald-700 font-semibold">Telah Bergabung</span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs">
                    <span className="text-[10px] font-bold text-rose-500 uppercase block">Tidak Ikut / Lewat</span>
                    <span className="text-2xl font-black text-rose-600 block mt-1">
                      {userIncidentalMissedCount}
                    </span>
                    <span className="text-[10px] text-rose-700 font-semibold">Belum Ikut</span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs">
                    <span className="text-[10px] font-bold text-amber-500 uppercase block">Partisipasi</span>
                    <span className="text-2xl font-black text-amber-600 block mt-1">
                      {userIncidentalRate}%
                    </span>
                    <span className="text-[10px] text-amber-800 font-bold">
                      {userIncidentalRate >= 80 ? 'Target Tercapai ✓' : 'Di Bawah 80%'}
                    </span>
                  </div>
                </div>

                {/* List of Incidental Tasks for this user */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-2.5 text-xs">
                  <h4 className="font-bold text-xs text-slate-900 uppercase tracking-wide flex items-center justify-between">
                    <span>Daftar Tugas Insidental Terkait ({userIncidentalTasksList.length} Tugas):</span>
                    <span className="text-[11px] text-slate-400 font-normal">Periode Terpilih</span>
                  </h4>

                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {userIncidentalTasksList.length > 0 ? (
                      userIncidentalTasksList.map(({ job, isJoined, isCompleted }) => (
                        <div
                          key={job.id}
                          className="p-2.5 rounded-xl border border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[9px]">
                                {job.targetUnit}
                              </span>
                              <span className="text-[10px] text-slate-500">{job.date}</span>
                              <span className="font-bold text-slate-900 truncate text-[11px]">{job.title}</span>
                            </div>
                            <span className="text-[10px] text-slate-500 block truncate">{job.targetArea || 'Area Sekolah'}</span>
                          </div>

                          <span
                            className={`px-2 py-1 rounded-lg text-[10px] font-bold shrink-0 flex items-center gap-1 ${
                              isCompleted
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : isJoined
                                ? 'bg-sky-100 text-sky-800 border border-sky-300'
                                : 'bg-rose-100 text-rose-800 border border-rose-200'
                            }`}
                          >
                            {isCompleted ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" />
                                Selesai
                              </>
                            ) : isJoined ? (
                              <>
                                <Clock className="w-3 h-3 text-sky-600" />
                                Ikut Serta
                              </>
                            ) : (
                              <>
                                <X className="w-3 h-3 text-rose-600" />
                                Belum Ikut
                              </>
                            )}
                          </span>
                        </div>
                      ))
                    ) : (
                      <p className="text-slate-400 italic text-center py-4">
                        Tidak ada tugas insidental untuk periode dan filter ini.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Initiative & Additional Tasks Diagram */}
          <InitiativeDiagramSection activeUser={activeUser} allUsers={allUsers} isAdmin={!isKepalaUnit} />
        </div>
      )}

      {/* TAB: DIAGRAM INISIATIF TUGAS TAMBAHAN TIM (PLH & OB) */}
      {adminTab === 'inisiatif_diagram' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          <InitiativeDiagramSection activeUser={activeUser} allUsers={allUsers} isAdmin={!isKepalaUnit} />
        </div>
      )}

      {/* TAB 2: REKAP LOG TUGAS & INSPEKSI */}
      {adminTab === 'rekap_tugas' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          {/* Search bar & status filter */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Cari nama staff, judul pekerjaan, atau unit..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-700">Status:</span>
              <select
                value={selectedStatusFilter}
                onChange={(e) => setSelectedStatusFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-medium"
              >
                <option value="Semua">Semua Status</option>
                <option value="Selesai">Tepat Waktu (Selesai)</option>
                <option value="Terlambat">Semua Terlambat</option>
                <option value="Terlambat_SudahLapor">✓ Terlambat (Sudah Lapor Alasan)</option>
                <option value="Terlambat_BelumLapor">⚠️ Terlambat (Belum Lapor Alasan)</option>
                <option value="Dinas Luar">Dinas Luar</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => openAdminPdfModal(undefined, undefined)}
              className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs whitespace-nowrap text-xs"
              title="Pilih filter Harian, Mingguan, atau Bulanan sebelum mengunduh PDF Work Order"
            >
              <Printer className="w-3.5 h-3.5 text-emerald-200" />
              <span>📄 Unduh PDF Work Order</span>
            </button>
          </div>

          {/* Table Container */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="p-3">Waktu & Tanggal</th>
                    <th className="p-3">Staff / OB / OG</th>
                    <th className="p-3">Unit</th>
                    <th className="p-3">Pekerjaan Standar Kebersihan</th>
                    <th className="p-3">Kategori</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Alasan Telat / Catatan</th>
                    <th className="p-3">Bukti Foto Live</th>
                    <th className="p-3">Nilai Kord</th>
                    <th className="p-3 text-center">Aksi / Perbaiki</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700 font-medium">
                  {filteredTaskLogs.length > 0 ? (
                    filteredTaskLogs.slice(0, rekapVisibleCount).map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/80 transition">
                        <td className="p-3 whitespace-nowrap">
                          <div className="font-bold text-slate-900">{log.date}</div>
                          <div className="text-[11px] text-slate-400 font-mono">
                            {new Date(log.timestamp).toLocaleTimeString('id-ID', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}{' '}
                            WIB
                          </div>
                        </td>
                        <td className="p-3 font-bold text-slate-900 whitespace-nowrap">
                          {log.userName}
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-800 text-[10px] font-semibold">
                            {log.unit}
                          </span>
                        </td>
                        <td className="p-3 max-w-xs truncate" title={log.taskTitle}>
                          {log.taskTitle}
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-800">
                            {log.category} ({log.timingType})
                          </span>
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          {log.isLate || log.status === 'Terlambat' ? (
                            Boolean(log.lateReason && log.lateReason.trim().length > 0) ? (
                              <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-amber-100 text-amber-900 border border-amber-300 inline-flex items-center gap-1 shadow-2xs">
                                <Check className="w-3 h-3 text-emerald-700" /> Telat (Sudah Lapor)
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-rose-100 text-rose-800 border border-rose-300 inline-flex items-center gap-1 shadow-2xs">
                                <AlertTriangle className="w-3 h-3 text-rose-600" /> Telat (Belum Lapor)
                              </span>
                            )
                          ) : log.status === 'Selesai' ? (
                            <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-emerald-100 text-emerald-800">
                              Selesai
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-blue-100 text-blue-800">
                              {log.status}
                            </span>
                          )}
                        </td>
                        <td className="p-3 max-w-xs text-[11px]">
                          {log.lateReason ? (
                            <div className="p-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 font-semibold text-[11px] leading-tight">
                              <span className="text-[9px] font-bold text-amber-800 uppercase block mb-0.5">
                                Alasan Telat:
                              </span>
                              "{log.lateReason}"
                            </div>
                          ) : log.notes ? (
                            <span className="italic text-slate-500">{log.notes}</span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          {log.photoUrl ? (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <button
                                onClick={() => setPhotoPreview(log.photoUrl!)}
                                className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-bold text-[11px] flex items-center gap-1 cursor-pointer border border-emerald-200 transition"
                                title="Lihat Foto Bukti"
                              >
                                <Eye className="w-3 h-3" /> Foto Live
                              </button>
                              <button
                                onClick={() => handleOpenEditLog(log)}
                                className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 transition cursor-pointer"
                                title="Perbaiki / Ganti Bukti Foto"
                              >
                                <Camera className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => handleOpenEditLog(log)}
                              className="px-2 py-1 rounded-lg bg-amber-50 text-amber-800 hover:bg-amber-100 font-medium text-[10px] flex items-center gap-1 cursor-pointer border border-amber-200 transition"
                              title="Unggah / Tambah Bukti Foto"
                            >
                              <Upload className="w-3 h-3" /> Tambah Foto
                            </button>
                          )}
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          {log.kordinatorScore ? (
                            <span className="font-extrabold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">
                              ⭐ {log.kordinatorScore}
                            </span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="p-3 whitespace-nowrap text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              onClick={() => handleOpenEditLog(log)}
                              className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-[11px] flex items-center gap-1 transition cursor-pointer shadow-2xs"
                              title="Perbaiki Data Log & Bukti Foto"
                            >
                              <Edit2 className="w-3 h-3 text-sky-400" />
                              <span>Perbaiki</span>
                            </button>
                            <button
                              onClick={() => handleDeleteLogClick(log.id, log.taskTitle, log.userName)}
                              className="p-1 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 transition cursor-pointer"
                              title="Hapus Log Tugas"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={10} className="p-8 text-center text-slate-400">
                        Tidak ada log tugas yang cocok dengan filter yang dipilih.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {filteredTaskLogs.length > rekapVisibleCount && (
              <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-600 font-medium">
                  Menampilkan {Math.min(rekapVisibleCount, filteredTaskLogs.length)} dari {filteredTaskLogs.length} log tugas
                </span>
                <button
                  type="button"
                  onClick={() => setRekapVisibleCount((c) => c + 50)}
                  className="px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold transition cursor-pointer"
                >
                  Tampilkan 50 Log Berikutnya ({filteredTaskLogs.length - rekapVisibleCount} lagi)
                </button>
              </div>
            )}
          </div>

          {/* MISSED TASKS SECTION: Rekap Pekerjaan Yang Tidak Dikerjakan */}
          <div className="bg-white border border-rose-200/80 rounded-2xl p-5 shadow-xs space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-rose-100 text-rose-800 rounded-xl">
                  <XCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm sm:text-base text-rose-950">
                    Rekap Pekerjaan yang Tidak Dikerjakan (Missed Tasks) & Penilaian Kepatuhan
                  </h3>
                  <p className="text-xs text-rose-800/80">
                    Daftar tugas standar kebersihan harian yang belum dikerjakan staff pada tanggal <strong>{startDate}</strong>.
                    {(isSelectedDateDayOff.isOff || isJakartaWeekend(startDate)) && (
                      <span>
                        {' '}
                        (Catatan: {isSelectedDateDayOff.reason || 'Akhir Pekan (Sabtu/Minggu)'} — tugas harian nonaktif tanpa penalti; Mingguan/Bulanan tetap aktif)
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <span className="px-3 py-1 bg-rose-50 text-rose-700 rounded-full font-bold text-xs border border-rose-200 whitespace-nowrap">
                {missedTasksSummary.reduce((acc, curr) => acc + curr.missedCount, 0)} Total Tugas Belum Selesai
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {missedTasksSummary.map(({ user, totalAssigned, completedCount, missedCount, missedTasks, complianceRate }) => (
                <div
                  key={user.id}
                  className={`p-4 rounded-xl border transition ${
                    missedCount > 0
                      ? 'bg-rose-50/40 border-rose-200'
                      : 'bg-emerald-50/40 border-emerald-200'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="font-bold text-slate-900 text-xs sm:text-sm">{user.name}</h4>
                        {user.role === 'kordinator' && (
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">
                            Kordinator
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-500 font-semibold">Unit {user.unit}</span>
                    </div>
                    <div className="text-right">
                      <span
                        className={`text-xs font-black px-2 py-0.5 rounded-md ${
                          complianceRate >= 80
                            ? 'bg-emerald-100 text-emerald-800'
                            : complianceRate >= 50
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {complianceRate}% Kepatuhan
                      </span>
                    </div>
                  </div>

                  <div className="mt-2 text-xs flex items-center justify-between text-slate-600">
                    <span>Selesai: <strong>{completedCount}</strong> / {totalAssigned}</span>
                    <span className={missedCount > 0 ? 'text-rose-700 font-bold' : 'text-emerald-700 font-bold'}>
                      {missedCount > 0 ? `${missedCount} Belum Dikerjakan` : 'Semua Selesai ✓'}
                    </span>
                  </div>

                  {missedTasks.length > 0 && (
                    <div className="mt-3 pt-2 border-t border-rose-200/60 space-y-1">
                      <span className="text-[10px] font-bold text-rose-900 uppercase">Tugas Yang Terlewat:</span>
                      <ul className="text-[11px] text-rose-800 space-y-0.5 list-disc list-inside">
                        {missedTasks.slice(0, 3).map((mt) => (
                          <li key={mt.id} className="truncate" title={mt.title}>
                            {mt.title} ({mt.timingType})
                          </li>
                        ))}
                        {missedTasks.length > 3 && (
                          <li className="font-semibold">+ {missedTasks.length - 3} tugas lainnya</li>
                        )}
                      </ul>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: JOB BARENG (PEKERJAAN MENDADAK) */}
      {adminTab === 'job_bareng' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-amber-500" />
                Pekerjaan Mendadak / Job Bareng Bersama
              </h3>
              <p className="text-xs text-slate-500">
                Pekerjaan yang ditambahkan Admin akan otomatis muncul di aplikasi seluruh staff terkait,
                lengkap dengan rekap keaktifan, persentase kehadiran, dan akumulasi poin kinerja.
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap shrink-0">
              <button
                type="button"
                onClick={() => openAdminPdfModal(['job_bareng'], 'monthly')}
                className="px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                title="Unduh rekap PDF seluruh Job Bareng & Tugas Insidental"
              >
                <Printer className="w-4 h-4 text-emerald-400" />
                <span>Unduh Rekap PDF</span>
              </button>
              <button
                onClick={() => setIsCreatingJob(true)}
                className="px-4 py-2.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white rounded-xl font-bold text-xs shadow-md transition flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>+ Buat Job Bareng Baru</span>
              </button>
            </div>
          </div>

          {/* Division Filter for Job Bareng */}
          <div className="flex items-center gap-1.5 p-1 bg-white border border-slate-200 rounded-xl w-fit shadow-2xs">
            <span className="text-[11px] font-bold text-slate-500 px-2.5">Filter Divisi:</span>
            <button
              onClick={() => setSelectedDivisionFilter('Semua')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                selectedDivisionFilter === 'Semua'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Semua Divisi
            </button>
            <button
              onClick={() => setSelectedDivisionFilter('OB')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1 ${
                selectedDivisionFilter === 'OB'
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span>🧹</span>
              <span>Divisi OB</span>
            </button>
            <button
              onClick={() => setSelectedDivisionFilter('PLH')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1 ${
                selectedDivisionFilter === 'PLH'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span>🌿</span>
              <span>Divisi PLH</span>
            </button>
          </div>

          {/* Job Bareng Cards List with live participant tracking and percentage calculations */}
          <div className="space-y-3">
            {jobBarengStats.slice(0, jobBarengVisibleCount).map(({ job, targetCount, joinedCount, completedCount, participationRate, completionRate, totalPointsAwarded, joinedUsers, completedUsers, notJoinedUsers }) => (
              <div
                key={job.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3.5 text-xs"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] ${
                        job.division === 'PLH'
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                          : job.division === 'OB'
                          ? 'bg-sky-100 text-sky-800 border border-sky-300'
                          : 'bg-slate-100 text-slate-700 border border-slate-300'
                      }`}>
                        {job.division === 'PLH' ? '🌿 Divisi PLH' : job.division === 'OB' ? '🧹 Divisi OB' : '🌐 Semua Divisi'}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold text-[10px]">
                        Target Unit: {job.targetUnit}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Oleh {job.createdByName} • {job.date} ({job.timeTarget || 'Waktu Fleksibel'})
                      </span>
                      {job.targetArea && (
                        <span className="text-[11px] text-slate-500">
                          • Lokasi: <strong>{job.targetArea}</strong>
                        </span>
                      )}
                    </div>
                    <h4 className="font-bold text-base text-slate-900">{job.title}</h4>
                    <p className="text-slate-600">{job.description}</p>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2">
                      <div className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-center">
                        <span className="block text-lg font-black text-amber-600 leading-none">
                          {participationRate}%
                        </span>
                        <span className="text-[9px] font-bold text-amber-800 uppercase">
                          Ikut Serta
                        </span>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                        {job.status}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          printHtmlAsPdf(
                            generateJobBarengPdf(job),
                            `SPK_${job.division || 'Umum'}_${job.id}`
                          )
                        }
                        className="px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-[11px] flex items-center gap-1 transition cursor-pointer shadow-2xs"
                        title="Cetak Surat Perintah Kerja (SPK) format PDF"
                      >
                        <Printer className="w-3.5 h-3.5 text-sky-600" />
                        <span>Unduh SPK (PDF)</span>
                      </button>
                      <span className="text-[11px] font-bold text-emerald-700">
                        +{totalPointsAwarded} Poin
                      </span>
                    </div>
                  </div>
                </div>

                {/* Progress Bar of participation */}
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-2">
                  <div className="flex justify-between items-center text-[11px] text-slate-700">
                    <span>
                      Kehadiran Staff: <strong>{joinedCount}</strong> dari {targetCount} Petugas ({participationRate}%)
                    </span>
                    <span className="font-bold text-emerald-700">
                      Selesai: {completedCount} Petugas ({completionRate}%)
                    </span>
                  </div>

                  <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-2 rounded-full transition-all duration-500 ${
                        participationRate >= 80
                          ? 'bg-emerald-500'
                          : participationRate >= 50
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                      }`}
                      style={{ width: `${participationRate}%` }}
                    />
                  </div>
                </div>

                {/* Participants attendance breakdown */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-slate-800">
                      Daftar Status Kehadiran Staff Unit {job.targetUnit}:
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Aturan: Gabung = +5 poin | Selesai = +10 poin
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {completedUsers.map((u) => (
                      <span
                        key={u.id}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300 flex items-center gap-1"
                      >
                        <Check className="w-3 h-3 text-emerald-700" />
                        {u.name} ({u.unit}): Selesai (+10 Pts)
                      </span>
                    ))}

                    {joinedUsers
                      .filter((u) => !job.completedUserIds.includes(u.id))
                      .map((u) => (
                        <span
                          key={u.id}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1"
                        >
                          <Clock className="w-3 h-3 text-amber-700" />
                          {u.name} ({u.unit}): Sedang Ikut (+5 Pts)
                        </span>
                      ))}

                    {notJoinedUsers.map((u) => (
                      <span
                        key={u.id}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-normal bg-slate-100 text-slate-400 border border-slate-200"
                      >
                        {u.name} ({u.unit}): Belum Bergabung
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
            {jobBarengStats.length > jobBarengVisibleCount && (
              <button
                type="button"
                onClick={() => setJobBarengVisibleCount((c) => c + 20)}
                className="w-full py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs transition cursor-pointer"
              >
                Tampilkan Lebih Banyak ({jobBarengStats.length - jobBarengVisibleCount} Job Bareng lagi)
              </button>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: PERSETUJUAN DINAS LUAR */}
      {adminTab === 'dinas_luar' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
            <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
              <Plane className="w-5 h-5 text-blue-600" />
              Persetujuan Izin Dinas Luar OB/OG
            </h3>
            <p className="text-xs text-slate-500">
              Staff yang disetujui akan di-exempt tugas hariannya dengan status "Dinas Luar".
            </p>
          </div>

          <div className="space-y-3">
            {dinasRequests.length > 0 ? (
              dinasRequests.map((req) => (
                <div
                  key={req.id}
                  className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-slate-900">{req.userName}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                        Unit {req.unit}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          req.status === 'Disetujui'
                            ? 'bg-emerald-100 text-emerald-800'
                            : req.status === 'Ditolak'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {req.status}
                      </span>
                    </div>
                    <p className="text-slate-800">
                      <strong>Tujuan:</strong> {req.destination}
                    </p>
                    <p className="text-slate-600 italic">"{req.reason}"</p>
                    <span className="text-[10px] text-slate-400 block">
                      Tanggal Dinas: {req.date}
                    </span>
                  </div>

                  {req.status === 'Pending' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => onApproveDinas(req.id, false)}
                        className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold border border-rose-200 cursor-pointer"
                      >
                        Tolak
                      </button>
                      <button
                        onClick={() => onApproveDinas(req.id, true)}
                        className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold shadow-xs cursor-pointer"
                      >
                        Setujui Dinas Luar
                      </button>
                    </div>
                  )}
                </div>
              ))
            ) : (
              <p className="p-8 text-center text-slate-400 bg-white border border-slate-200 rounded-2xl text-xs">
                Tidak ada pengajuan dinas luar.
              </p>
            )}
          </div>
        </div>
      )}

      {/* TAB: EVALUASI PETUGAS OB OLEH KEPALA UNIT (AKUMULASI DENGAN KORDINATOR) */}
      {adminTab === 'evaluasi_unit' && (
        <div className="space-y-5 animate-in fade-in duration-150">
          {/* Header Banner */}
          <div className="bg-gradient-to-r from-indigo-900 via-slate-900 to-indigo-950 text-white rounded-3xl p-5 sm:p-6 shadow-xl border border-indigo-700/40 relative overflow-hidden">
            <div className="absolute -top-12 -right-12 w-48 h-48 bg-indigo-500/20 rounded-full blur-3xl pointer-events-none" />
            <div className="flex items-start justify-between gap-4 flex-wrap relative z-10">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-1 rounded-xl bg-amber-400 text-slate-950 font-black text-[11px] shadow-xs">
                    ⭐ KHUSUS KEPALA UNIT OB
                  </span>
                  <span className="px-2.5 py-1 rounded-xl bg-indigo-800 text-indigo-100 font-bold text-[11px] border border-indigo-600/50">
                    🏛️ Unit: {isKepalaUnit ? activeUser.unit : 'Semua Unit (Admin FM)'}
                  </span>
                  <span className="px-2.5 py-1 rounded-xl bg-emerald-700 text-emerald-100 font-bold text-[11px]">
                    🔄 Akumulasi Otomatis dengan Kordinator
                  </span>
                </div>
                <h3 className="font-extrabold text-lg sm:text-xl text-white tracking-tight">
                  Penilaian & Monitoring Kinerja OB oleh Kepala Unit
                </h3>
                <p className="text-xs sm:text-sm text-indigo-200/90 max-w-3xl leading-relaxed">
                  Kepala Unit berhak memberikan penilaian kebersihan untuk seluruh staf OB di unit masing-masing. Penilaian Kepala Unit akan otomatis digabungkan dengan penilaian Kordinator OB menjadi <strong>Nilai Akumulasi (Rata-rata Gabungan)</strong> dan tercatat rapi di Google Sheet.
                </p>
              </div>

              <div className="bg-white/10 backdrop-blur-md border border-white/20 p-3.5 rounded-2xl text-center shrink-0 min-w-[140px]">
                <span className="text-[10px] text-indigo-200 font-bold uppercase tracking-wider block">
                  Staf OB di Unit:
                </span>
                <span className="text-2xl font-black text-amber-300">
                  {unitOBStaffList.length} Petugas
                </span>
                <span className="text-[10px] text-indigo-300 block mt-0.5 font-medium">
                  {isKepalaUnit ? `Unit ${activeUser.unit}` : 'Terdaftar di Sistem'}
                </span>
              </div>
            </div>
          </div>

          {/* Alert Success Feedback */}
          {evalSuccessMsg && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-900 flex items-start gap-3 shadow-xs animate-in fade-in">
              <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <h4 className="font-extrabold text-xs sm:text-sm">Penilaian Berhasil Disimpan!</h4>
                <p className="text-xs text-emerald-700 mt-0.5 leading-relaxed">{evalSuccessMsg}</p>
              </div>
            </div>
          )}

          {/* Form Penilaian Mingguan Kepala Unit */}
          <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-xs space-y-5 text-xs">
            <div className="border-b border-slate-100 pb-4 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h4 className="font-extrabold text-slate-900 text-sm sm:text-base flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-indigo-600" />
                  <span>Formulir Penilaian 15 Standar Kebersihan (Skala 1.0 - 4.0)</span>
                </h4>
                <p className="text-slate-500 text-xs mt-0.5">
                  Pilih petugas OB dan hari evaluasi Sabtu untuk memasukkan atau memperbarui nilai.
                </p>
              </div>

              {/* Quick Set All Scores */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-bold text-slate-500 mr-1">Isi Cepat Semua:</span>
                <button
                  type="button"
                  onClick={() => handleSetAllEvalCategories(4)}
                  className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl font-bold text-[11px] cursor-pointer transition"
                >
                  Semua 4 ⭐
                </button>
                <button
                  type="button"
                  onClick={() => handleSetAllEvalCategories(3)}
                  className="px-2.5 py-1 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded-xl font-bold text-[11px] cursor-pointer transition"
                >
                  Semua 3 ⭐
                </button>
                <button
                  type="button"
                  onClick={() => handleSetAllEvalCategories(2)}
                  className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl font-bold text-[11px] cursor-pointer transition"
                >
                  Semua 2 ⭐
                </button>
              </div>
            </div>

            <form onSubmit={handleSaveKepalaUnitEvaluation} className="space-y-5">
              {/* Selector Row: Petugas & Tanggal Evaluasi */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Pilih Petugas OB yang Dinilai:</span>
                  </label>
                  {unitOBStaffList.length > 0 ? (
                    <select
                      value={evalStaffId || unitOBStaffList[0]?.id || ''}
                      onChange={(e) => setEvalStaffId(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300 font-bold text-slate-900 text-xs focus:ring-2 focus:ring-indigo-500 bg-slate-50/60 focus:bg-white"
                    >
                      {unitOBStaffList.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name} — Unit {st.unit} ({st.username})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs">
                      Belum ada staf OB yang terdaftar pada unit ini ({activeUser.unit}). Pastikan data akun terdaftar di sheet <strong>Users</strong>.
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Pekan Evaluasi Hari Sabtu:</span>
                  </label>
                  <select
                    value={evalSaturdayDate}
                    onChange={(e) => setEvalSaturdayDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300 font-bold text-slate-900 text-xs focus:ring-2 focus:ring-indigo-500 bg-slate-50/60 focus:bg-white"
                  >
                    {saturdayOptionsList.map((sat) => (
                      <option key={sat.isoDate} value={sat.isoDate}>
                        {sat.formattedFull}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Status Akumulasi & Perbandingan dengan Kordinator */}
              {(() => {
                const currentStaff = allUsers.find((u) => u.id === (evalStaffId || unitOBStaffList[0]?.id));
                const matchedExisting = weeklyScores.find(
                  (w) =>
                    w.userId === currentStaff?.id &&
                    ((w.saturdayDate && w.saturdayDate === evalSaturdayDate) ||
                      (w.dateRange && w.dateRange.includes(evalSaturdayDate)))
                );
                const hasKordScore = matchedExisting?.kordinatorScore !== undefined;
                const kordScoreVal = matchedExisting?.kordinatorScore ?? (matchedExisting?.evaluatorRole === 'kordinator' ? matchedExisting.score : undefined);
                const hasKuScore = matchedExisting?.kepalaUnitScore !== undefined;
                const kuScoreVal = matchedExisting?.kepalaUnitScore;
                const accumulatedFinal = matchedExisting?.accumulatedScore ?? (kordScoreVal !== undefined && kuScoreVal !== undefined ? Number(((kordScoreVal + kuScoreVal) / 2).toFixed(2)) : undefined);

                return (
                  <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-base">⚖️</span>
                        <h5 className="font-extrabold text-indigo-950 text-xs sm:text-sm">
                          Status Evaluasi & Akumulasi untuk {currentStaff?.name || 'Petugas'}:
                        </h5>
                      </div>
                      <span className="text-[11px] font-semibold text-indigo-700">
                        {saturdayOptionsList.find((o) => o.isoDate === evalSaturdayDate)?.formattedFull || formatSaturdayDate(evalSaturdayDate)}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-center">
                      {/* Nilai Kepala Unit */}
                      <div className="p-3 bg-white rounded-xl border border-indigo-200 shadow-2xs">
                        <span className="text-[10px] text-slate-500 font-bold uppercase block">
                          Nilai Kepala Unit (Input Ini):
                        </span>
                        <div className="flex items-center justify-center gap-1.5 mt-1">
                          <span className="text-2xl font-black text-indigo-700">
                            {currentLiveEvalAvg.toFixed(2)}
                          </span>
                          <span className="text-xs text-slate-400 font-bold">/ 4.0</span>
                        </div>
                        <span className="text-[10px] text-indigo-600 block mt-0.5 font-medium">
                          {hasKuScore ? `Tersimpan: ${kuScoreVal?.toFixed(2)}` : 'Belum tersimpan'}
                        </span>
                      </div>

                      {/* Nilai Kordinator OB */}
                      <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
                        <span className="text-[10px] text-slate-500 font-bold uppercase block">
                          Nilai Kordinator OB:
                        </span>
                        <div className="flex items-center justify-center gap-1.5 mt-1">
                          <span className={`text-2xl font-black ${hasKordScore ? 'text-sky-700' : 'text-slate-400'}`}>
                            {hasKordScore ? kordScoreVal?.toFixed(2) : '—'}
                          </span>
                          <span className="text-xs text-slate-400 font-bold">/ 4.0</span>
                        </div>
                        <span className="text-[10px] text-slate-500 block mt-0.5 truncate font-medium">
                          {hasKordScore ? `Oleh: ${matchedExisting?.kordinatorName || 'Kord OB'}` : 'Menunggu input Kordinator'}
                        </span>
                      </div>

                      {/* Akumulasi Gabungan */}
                      <div className="p-3 bg-gradient-to-br from-amber-50 to-amber-100/60 rounded-xl border border-amber-300 shadow-2xs">
                        <span className="text-[10px] text-amber-900 font-extrabold uppercase block">
                          🌟 Hasil Akumulasi Gabungan:
                        </span>
                        <div className="flex items-center justify-center gap-1.5 mt-1">
                          <span className="text-2xl font-black text-amber-600">
                            {hasKordScore
                              ? Number(((kordScoreVal! + currentLiveEvalAvg) / 2).toFixed(2))
                              : currentLiveEvalAvg.toFixed(2)}
                          </span>
                          <span className="text-xs text-amber-700 font-bold">/ 4.0</span>
                        </div>
                        <span className="text-[10px] text-amber-800 font-bold block mt-0.5">
                          {hasKordScore
                            ? '50% Kepala Unit + 50% Kordinator'
                            : 'Nilai sementara Kepala Unit'}
                        </span>
                      </div>
                    </div>

                    {hasKordScore && matchedExisting?.notes && (
                      <div className="p-2.5 bg-white/90 rounded-xl border border-sky-200 text-sky-900 text-[11px] flex items-start gap-2">
                        <span className="font-bold shrink-0">📝 Arahan Kordinator:</span>
                        <span className="italic">"{matchedExisting.notes}"</span>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 15 Kategori Penilaian Bersih OB */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-slate-800">
                    Beri Nilai Per Kategori Kebersihan (1 = Kurang, 2 = Cukup, 3 = Bersih Standar, 4 = Sangat Bersih):
                  </label>
                  <span className="text-[11px] text-indigo-700 font-bold">
                    Rata-rata: {currentLiveEvalAvg.toFixed(2)} / 4.00
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {EVALUATION_CATEGORIES.map((cat, idx) => {
                    const currentVal = evalCategoryScores[cat] || 4;
                    return (
                      <div
                        key={cat}
                        className="p-3 bg-slate-50 hover:bg-slate-100/80 rounded-2xl border border-slate-200/90 transition flex flex-col justify-between gap-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-bold text-slate-900 text-xs">
                            <span className="text-slate-400 font-mono text-[10px] mr-1">#{idx + 1}</span>
                            {cat}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-lg text-xs font-black shrink-0 ${
                              currentVal === 4
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : currentVal === 3
                                ? 'bg-sky-100 text-sky-800 border border-sky-300'
                                : currentVal === 2
                                ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                : 'bg-rose-100 text-rose-800 border border-rose-300'
                            }`}
                          >
                            ⭐ {currentVal}
                          </span>
                        </div>

                        {/* Button 1 - 4 Selection */}
                        <div className="grid grid-cols-4 gap-1 pt-1 border-t border-slate-200/60">
                          {[1, 2, 3, 4].map((num) => (
                            <button
                              key={num}
                              type="button"
                              onClick={() => {
                                setEvalCategoryScores((prev) => ({
                                  ...prev,
                                  [cat]: num,
                                }));
                              }}
                              className={`py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                                currentVal === num
                                  ? num === 4
                                    ? 'bg-emerald-600 text-white shadow-xs'
                                    : num === 3
                                    ? 'bg-sky-600 text-white shadow-xs'
                                    : num === 2
                                    ? 'bg-amber-500 text-white shadow-xs'
                                    : 'bg-rose-600 text-white shadow-xs'
                                  : 'bg-white hover:bg-slate-200 text-slate-700 border border-slate-200'
                              }`}
                            >
                              {num}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Catatan & Arahan Kepala Unit */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  Catatan & Evaluasi Khusus Kepala Unit untuk Petugas:
                </label>
                <textarea
                  rows={3}
                  value={evalNotes}
                  onChange={(e) => setEvalNotes(e.target.value)}
                  placeholder="Contoh: Kebersihan ruang kelas dan toilet lantai 1 sangat baik. Harap perhatikan kerapihan nat lantai dekat wastafel dan pastikan pengharum ruangan selalu diisi..."
                  className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300 text-slate-800 text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none bg-slate-50/50 focus:bg-white leading-relaxed"
                />
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={unitOBStaffList.length === 0}
                className="w-full py-3.5 px-4 rounded-2xl bg-indigo-700 hover:bg-indigo-800 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md transition cursor-pointer active:scale-98 disabled:opacity-50"
              >
                <Award className="w-4 h-4 text-amber-300" />
                <span>
                  Simpan Penilaian Kepala Unit (Rata-rata: {currentLiveEvalAvg.toFixed(2)}/4.00) & Akumulasikan Otomatis
                </span>
              </button>
            </form>
          </div>

          {/* Tabel / Kartu Rekap Riwayat Penilaian Unit & Akumulasi */}
          <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-xs space-y-4 text-xs">
            <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-100 pb-3">
              <div>
                <h4 className="font-extrabold text-slate-900 text-sm sm:text-base flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                  <span>Rekap Riwayat Penilaian & Akumulasi ({isKepalaUnit ? `Unit ${activeUser.unit}` : 'Semua Unit'})</span>
                </h4>
                <p className="text-slate-500 text-xs mt-0.5">
                  Daftar nilai gabungan Kepala Unit dan Kordinator OB yang tersimpan di sistem & database Google Sheet.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() =>
                    openAdminPdfModal(['ringkasan_kpi', 'nilai_kordinator', 'sop_kriteria'], 'monthly')
                  }
                  className="px-3 py-1.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                  title="Unduh PDF Rata-rata Nilai Kordinator, Kepala Unit & Akumulasi"
                >
                  <Printer className="w-3.5 h-3.5 text-amber-300" />
                  <span>Unduh PDF Nilai Kordinator</span>
                </button>
                <span className="px-3 py-1 bg-indigo-50 text-indigo-900 border border-indigo-200 font-bold rounded-xl text-xs">
                  {evalWeeklyScoresList.length} Data Tercatat
                </span>
              </div>
            </div>

            <div className="space-y-3">
              {evalWeeklyScoresList
                .slice(0, evalVisibleCount)
                .map((ws) => {
                  const isExpanded = evalExpandedScoreId === ws.id;
                  const formattedDate = ws.saturdayDate ? formatSaturdayDate(ws.saturdayDate) : (ws.dateRange || 'Pekan Evaluasi');
                  const kuScoreVal = ws.kepalaUnitScore;
                  const kordScoreVal = ws.kordinatorScore ?? (ws.evaluatorRole === 'kordinator' ? ws.score : undefined);
                  const accumulatedVal = ws.accumulatedScore ?? ws.score;

                  return (
                    <div
                      key={ws.id}
                      className="p-4 bg-slate-50/90 hover:bg-slate-50 rounded-2xl border border-slate-200 space-y-3 transition"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-extrabold text-slate-900 text-sm">{ws.userName}</span>
                            <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 font-bold text-[10px]">
                              Unit {ws.unit}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-bold text-[10px] flex items-center gap-1">
                              <Calendar className="w-3 h-3 text-amber-700" />
                              {formattedDate}
                            </span>
                            {ws.evaluatorRole === 'gabungan' ? (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                                ✨ Gabungan Terakumulasi
                              </span>
                            ) : ws.evaluatorRole === 'kepala_unit' ? (
                              <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 font-bold text-[10px]">
                                🏛️ Baru Kepala Unit
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-md bg-sky-100 text-sky-800 font-bold text-[10px]">
                                🧹 Baru Kordinator
                              </span>
                            )}
                          </div>
                          {(ws.kepalaUnitNotes || ws.notes) && (
                            <p className="text-slate-600 text-xs italic">
                              "{ws.kepalaUnitNotes || ws.notes}"
                            </p>
                          )}
                        </div>

                        {/* Scores Badge Cluster */}
                        <div className="flex items-center gap-2 flex-wrap shrink-0">
                          {/* Kepala Unit Score */}
                          {kuScoreVal !== undefined && (
                            <div className="px-2.5 py-1 rounded-xl bg-indigo-50 border border-indigo-200 text-center">
                              <span className="text-[9px] text-indigo-700 font-bold block uppercase">Kepala Unit:</span>
                              <span className="text-xs font-black text-indigo-900">⭐ {kuScoreVal.toFixed(2)}</span>
                            </div>
                          )}

                          {/* Kordinator Score */}
                          {kordScoreVal !== undefined && (
                            <div className="px-2.5 py-1 rounded-xl bg-sky-50 border border-sky-200 text-center">
                              <span className="text-[9px] text-sky-700 font-bold block uppercase">Kordinator:</span>
                              <span className="text-xs font-black text-sky-900">⭐ {kordScoreVal.toFixed(2)}</span>
                            </div>
                          )}

                          {/* Akumulasi */}
                          <div className="px-3 py-1.5 rounded-xl bg-gradient-to-br from-amber-100 to-amber-200 border border-amber-300 text-center shadow-2xs">
                            <span className="text-[9px] text-amber-900 font-black block uppercase">Akumulasi:</span>
                            <span className="text-sm font-black text-amber-950">⭐ {accumulatedVal.toFixed(2)} / 4.0</span>
                          </div>

                          <button
                            type="button"
                            onClick={() => setEvalExpandedScoreId(isExpanded ? null : ws.id)}
                            className="p-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 cursor-pointer"
                          >
                            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      {/* Expandable Breakdown */}
                      {isExpanded && ws.categoryScores && (
                        <div className="pt-3 border-t border-slate-200 space-y-2 animate-in fade-in">
                          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                            Rincian 15 Kategori Kebersihan:
                          </span>
                          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1.5">
                            {Object.entries(ws.categoryScores).map(([cat, val]) => (
                              <div
                                key={cat}
                                className="p-2 bg-white rounded-xl border border-slate-200 flex items-center justify-between text-[11px]"
                              >
                                <span className="text-slate-700 truncate pr-1 font-medium">{cat}</span>
                                <span className="font-black text-indigo-700 shrink-0">⭐ {Number(val) || 4}</span>
                              </div>
                            ))}
                          </div>
                          <div className="flex justify-between items-center text-[10px] text-slate-400 pt-1">
                            <span>Penilai Kepala Unit: {ws.kepalaUnitName || '—'}</span>
                            <span>Penilai Kordinator: {ws.kordinatorName || '—'}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              {evalWeeklyScoresList.length > evalVisibleCount && (
                <button
                  type="button"
                  onClick={() => setEvalVisibleCount((c) => c + 25)}
                  className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition cursor-pointer"
                >
                  Tampilkan Lebih Banyak ({evalWeeklyScoresList.length - evalVisibleCount} evaluasi lagi)
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {adminTab === 'manajemen_user' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
                <Users className="w-5 h-5 text-slate-800" />
                Manajemen User & Penugasan (OB & PLH)
              </h3>
              <p className="text-xs text-slate-500">
                Kelola data akun staf OB (Unit TK - Khaldun), staf PLH (Area Taman & Pohon), kordinator, dan rotasi tahunan.
              </p>
            </div>
            <button
              onClick={() => {
                setNewUserName('');
                setNewUserUsername('');
                setNewUserDivision('OB');
                setNewUserRole('user');
                setNewUserUnit('SD');
                setNewUserAssignedArea('Area Pos 1');
                setIsAddingUser(true);
              }}
              className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>+ Tambah Staff Baru</span>
            </button>
          </div>

          {/* Filter Bar */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => setUserManagementDivisionFilter('Semua')}
                className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${
                  userManagementDivisionFilter === 'Semua'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Semua ({allUsers.length})
              </button>
              <button
                onClick={() => setUserManagementDivisionFilter('PLH')}
                className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer flex items-center gap-1 ${
                  userManagementDivisionFilter === 'PLH'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200'
                }`}
              >
                <span>🌿 PLH ({allUsers.filter((u) => u.division === 'PLH').length})</span>
              </button>
              <button
                onClick={() => setUserManagementDivisionFilter('OB')}
                className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer flex items-center gap-1 ${
                  userManagementDivisionFilter === 'OB'
                    ? 'bg-sky-600 text-white'
                    : 'bg-sky-50 text-sky-800 hover:bg-sky-100 border border-sky-200'
                }`}
              >
                <span>🧹 OB ({allUsers.filter((u) => u.division !== 'PLH' && u.role !== 'admin').length})</span>
              </button>
              <button
                onClick={() => setUserManagementDivisionFilter('Kordinator')}
                className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer flex items-center gap-1 ${
                  userManagementDivisionFilter === 'Kordinator'
                    ? 'bg-amber-600 text-white'
                    : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200'
                }`}
              >
                <span>⭐ Kordinator & Admin ({allUsers.filter((u) => u.role === 'kordinator' || u.role === 'admin').length})</span>
              </button>
            </div>

            <div className="w-full sm:w-64">
              <input
                type="text"
                value={userManagementSearch}
                onChange={(e) => setUserManagementSearch(e.target.value)}
                placeholder="Cari nama, username, unit, area..."
                className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>
          </div>

          {/* User List Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {allUsers
              .filter((u) => {
                if (userManagementDivisionFilter === 'PLH') {
                  if (u.division !== 'PLH') return false;
                } else if (userManagementDivisionFilter === 'OB') {
                  if (u.division === 'PLH') return false;
                } else if (userManagementDivisionFilter === 'Kordinator') {
                  if (u.role !== 'kordinator' && u.role !== 'admin') return false;
                }

                if (userManagementSearch.trim()) {
                  const q = userManagementSearch.toLowerCase();
                  const mName = u.name.toLowerCase().includes(q);
                  const mUser = u.username.toLowerCase().includes(q);
                  const mUnit = u.unit.toLowerCase().includes(q);
                  const mArea = (u.assignedArea || '').toLowerCase().includes(q);
                  if (!mName && !mUser && !mUnit && !mArea) return false;
                }
                return true;
              })
              .map((u) => (
              <div
                key={u.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-full bg-slate-800 text-white flex items-center justify-center font-bold text-sm">
                      {u.name.charAt(0)}
                    </div>
                    <div>
                      <h4 className="font-bold text-sm text-slate-900">{u.name}</h4>
                      <span className="text-[11px] text-slate-400">@{u.username}</span>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                      u.status === 'Aktif'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {u.status}
                  </span>
                </div>

                {/* Unit, Role & Division Selectors (Quick annual update by Admin) */}
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">
                      Unit Kerja:
                    </label>
                    <select
                      value={u.unit}
                      onChange={(e) => {
                        const newUnit = e.target.value as UnitType;
                        onUpdateUser({
                          ...u,
                          unit: newUnit,
                          assignedArea: u.division === 'PLH' ? normalizePlhArea(newUnit) : u.assignedArea,
                        });
                      }}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 font-semibold bg-white text-xs"
                    >
                      {u.division === 'PLH' ? (
                        <>
                          <option value="Pos 1">Pos 1</option>
                          <option value="Pos 2">Pos 2</option>
                          <option value="Area Kolam Renang">Area Kolam Renang</option>
                          <option value="Area Ex Minifarm">Area Ex Minifarm</option>
                          <option value="Area Khaldun">Area Khaldun</option>
                          <option value="Semua Unit">Semua Unit (Kordinator)</option>
                        </>
                      ) : (
                        <>
                          <option value="TK">TK</option>
                          <option value="SD">SD</option>
                          <option value="SMP">SMP</option>
                          <option value="Pelangi Direktorat">Pelangi Direktorat</option>
                          <option value="Ar Razi">Ar Razi</option>
                          <option value="Khaldun">Khaldun</option>
                          <option value="Semua Unit">Semua Unit</option>
                        </>
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">
                      Divisi:
                    </label>
                    <select
                      value={u.division || 'OB'}
                      onChange={(e) => {
                        const newDiv = e.target.value as 'OB' | 'PLH';
                        onUpdateUser({
                          ...u,
                          division: newDiv,
                          unit: newDiv === 'PLH' ? 'Pos 1' : 'TK',
                          assignedArea: newDiv === 'PLH' ? 'Area Pos 1' : undefined,
                        });
                      }}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 font-semibold bg-white text-xs"
                    >
                      <option value="OB">🧹 OB</option>
                      <option value="PLH">🌿 PLH</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">
                      Role / Hak:
                    </label>
                    <select
                      value={u.role}
                      onChange={(e) =>
                        onUpdateUser({ ...u, role: e.target.value as UserRole })
                      }
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 font-semibold bg-white text-xs"
                    >
                      <option value="user">Staff</option>
                      <option value="kordinator">Kord</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>
                </div>

                {/* PLH Area Selector */}
                {u.division === 'PLH' && (
                  <div className="bg-emerald-50/60 p-2 rounded-xl border border-emerald-200/80">
                    <label className="block text-[10px] font-bold text-emerald-800 mb-1 flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-emerald-600" />
                      <span>Wilayah Penugasan Khusus PLH:</span>
                    </label>
                    <select
                      value={u.assignedArea || 'Area Pos 1'}
                      onChange={(e) =>
                        onUpdateUser({ ...u, assignedArea: e.target.value })
                      }
                      className="w-full px-2 py-1 rounded-lg border border-emerald-300 font-bold bg-white text-emerald-950 text-xs"
                    >
                      <option value="Area Pos 1">Area Pos 1 (Pintu Masuk)</option>
                      <option value="Area Pos 2">Area Pos 2 (Gerbang Belakang)</option>
                      <option value="Area Khaldun">Area Khaldun</option>
                      <option value="Area Ex Minifarm">Area Ex Minifarm</option>
                      <option value="Area Kolam Renang">Area Kolam Renang</option>
                      <option value="Area Lapangan Utama">Area Lapangan Utama</option>
                      <option value="Semua Area (Supervisi)">Semua Area (Supervisi)</option>
                    </select>
                  </div>
                )}

                {/* Resign / Status Toggle */}
                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <span className="text-[11px] text-slate-500">Status Kepegawaian:</span>
                  <button
                    onClick={() =>
                      onUpdateUser({
                        ...u,
                        status: u.status === 'Aktif' ? 'Resign' : 'Aktif',
                      })
                    }
                    className={`px-2 py-1 rounded text-[11px] font-bold transition cursor-pointer ${
                      u.status === 'Aktif'
                        ? 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                        : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    }`}
                  >
                    {u.status === 'Aktif' ? 'Tandai Resign' : 'Aktifkan Kembali'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 6: MASTER SOP TASKS */}
      {adminTab === 'master_task' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
                <Building2 className="w-5 h-5 text-emerald-600" />
                Master Task Standar Kebersihan & Penugasan Individu
              </h3>
              <p className="text-xs text-slate-500">
                Atur tugas standar kebersihan dan tentukan penugasan khusus per staff OB/OG atau tugas bersama per unit.
              </p>
            </div>
            {!isKepalaUnit && (
              <button
                onClick={() => {
                  setEditingTask(null);
                  setTaskTitle('');
                  setTaskCategory('Harian');
                  setTaskTiming('pre_readiness');
                  setTaskUnit('Semua Unit');
                  setTaskArea('');
                  setTaskAssignee('Semua Petugas');
                  setTaskInstructionsText('');
                  setTaskPhotoRequired(true);
                  setTaskStandardPhotoUrl('');
                  setIsAddingTask(true);
                }}
                className="px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer self-start sm:self-auto"
              >
                <Plus className="w-4 h-4" />
                <span>+ Tambah Master Task</span>
              </button>
            )}
          </div>

          {/* Filter Bar for Master Tasks */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs flex flex-wrap items-center gap-3 text-xs">
            {/* Division Filter Pills */}
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
              <button
                onClick={() => setMasterTaskDivisionFilter('Semua')}
                className={`px-2.5 py-1 rounded-lg font-bold text-xs transition cursor-pointer ${
                  masterTaskDivisionFilter === 'Semua'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                Semua Divisi
              </button>
              <button
                onClick={() => setMasterTaskDivisionFilter('OB')}
                className={`px-2.5 py-1 rounded-lg font-bold text-xs transition cursor-pointer flex items-center gap-1 ${
                  masterTaskDivisionFilter === 'OB'
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-sky-700 hover:bg-white/60'
                }`}
              >
                <span>🧹 OB</span>
              </button>
              <button
                onClick={() => setMasterTaskDivisionFilter('PLH')}
                className={`px-2.5 py-1 rounded-lg font-bold text-xs transition cursor-pointer flex items-center gap-1 ${
                  masterTaskDivisionFilter === 'PLH'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-emerald-700 hover:bg-white/60'
                }`}
              >
                <span>🌿 PLH</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="font-bold text-slate-700">Filter Unit:</span>
              <select
                value={selectedUnitFilter}
                onChange={(e) => setSelectedUnitFilter(e.target.value as any)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-medium"
              >
                <option value="Semua">Semua Unit</option>
                <option value="TK">TK</option>
                <option value="SD">SD</option>
                <option value="SMP">SMP</option>
                <option value="Pelangi Direktorat">Pelangi</option>
                <option value="Ar Razi">Ar Razi</option>
                <option value="Khaldun">Khaldun</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="font-bold text-slate-700">Petugas / Assignee:</span>
              <select
                value={taskAssigneeFilter}
                onChange={(e) => setTaskAssigneeFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-medium"
              >
                <option value="Semua">Semua Petugas & Penugasan</option>
                <option value="Semua Petugas">Tugas Bersama (Semua Petugas)</option>
                {allUsers
                  .filter((u) => u.role === 'user' && u.status === 'Aktif')
                  .filter((u) => masterTaskDivisionFilter === 'Semua' || (u.division || 'OB') === masterTaskDivisionFilter)
                  .map((u) => (
                    <option key={u.id} value={u.name}>
                      👤 {u.name} ({u.division || 'OB'} - {u.unit})
                    </option>
                  ))}
              </select>
            </div>

            <div className="ml-auto text-slate-500 font-semibold text-[11px]">
              Total Master Task:{' '}
              <strong className="text-slate-800 font-black">
                {filteredMasterTasksList.length}
              </strong>
            </div>
          </div>

          <div className="space-y-2.5">
            {filteredMasterTasksList
              .slice(0, masterTaskVisibleCount)
              .map((t) => {
                const isActive = isMasterTaskActive(t);
                return (
                  <div
                    key={t.id}
                    className={`bg-white border rounded-2xl p-4 shadow-xs space-y-2 text-xs transition ${
                      isActive ? 'border-slate-200 hover:border-emerald-300' : 'border-rose-200 bg-rose-50/20 opacity-80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          {/* Active / Nonaktif Status Pill */}
                          <button
                            onClick={() => {
                              onUpdateMasterTask({ ...t, isActive: !isActive });
                            }}
                            title="Klik untuk mengubah status aktif/nonaktif"
                            className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] cursor-pointer flex items-center gap-1 transition ${
                              isActive
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 hover:bg-emerald-200'
                                : 'bg-rose-100 text-rose-800 border border-rose-300 hover:bg-rose-200'
                            }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-600' : 'bg-rose-600'}`}></span>
                            <span>{isActive ? 'Aktif di Harian' : 'Nonaktif (Off)'}</span>
                          </button>

                          {/* Division Badge */}
                          <span
                            className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                              (t.division || 'OB') === 'PLH'
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                : 'bg-sky-100 text-sky-800 border border-sky-200'
                            }`}
                          >
                            {(t.division || 'OB') === 'PLH' ? '🌿 PLH' : '🧹 OB'}
                          </span>

                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-800 font-bold text-[10px]">
                            {t.category} ({t.timingType})
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold text-[10px]">
                            Unit: {t.unit}
                          </span>
                          {t.assignee && t.assignee !== 'Semua Petugas' ? (
                            <span className="px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-900 font-bold text-[10px] border border-sky-200 flex items-center gap-1">
                              👤 Petugas: {t.assignee}
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium text-[10px] border border-slate-200">
                              👥 Bersama: Semua Petugas {t.unit}
                            </span>
                          )}
                          {t.photoRequired && (
                            <span className="text-emerald-700 font-bold text-[10px]">
                              📷 Foto Wajib
                            </span>
                          )}
                          {t.standardPhotoUrl && (
                            <a
                              href={t.standardPhotoUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[10px] hover:bg-amber-100 transition"
                            >
                              🖼️ Contoh Standar Kebersihan ↗
                            </a>
                          )}
                        </div>
                        <h4 className="font-bold text-sm text-slate-900 mt-1">{t.title}</h4>
                        {t.area && <p className="text-slate-500">Area: {t.area}</p>}
                      </div>

                      {!isKepalaUnit && (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => {
                              setEditingTask(t);
                              setTaskTitle(t.title);
                              setTaskCategory(t.category as any);
                              setTaskTiming(t.timingType);
                              setTaskUnit(t.unit);
                              setTaskArea(t.area || '');
                              setTaskAssignee(t.assignee || 'Semua Petugas');
                              setTaskDivision(t.division || 'OB');
                              setTaskInstructionsText(t.instructions.join('\n'));
                              setTaskPhotoRequired(t.photoRequired);
                              setTaskStandardPhotoUrl(t.standardPhotoUrl || '');
                              setTaskIsActive(isMasterTaskActive(t));
                              setIsEditingTaskModal(true);
                            }}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                            title="Edit Task"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => onDeleteMasterTask(t.id)}
                            className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                            title="Hapus Task"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>

                    {t.instructions && t.instructions.length > 0 && (
                      <div className="p-3 bg-slate-50 rounded-xl space-y-1.5 text-slate-700 text-xs border border-slate-200/70">
                        <span className="font-bold text-slate-800 text-[11px] uppercase tracking-wider block">
                          Langkah Instruksi Standar Kebersihan:
                        </span>
                        <div className="space-y-1">
                          {parseInstructionSteps(t.instructions).map((ins, i) => (
                            <div key={i} className="flex items-start gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/60 shadow-2xs">
                              <span className="w-4 h-4 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                                {i + 1}
                              </span>
                              <span className="leading-relaxed text-slate-800">{ins}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            {filteredMasterTasksList.length > masterTaskVisibleCount && (
              <button
                type="button"
                onClick={() => setMasterTaskVisibleCount((c) => c + 30)}
                className="w-full py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs transition cursor-pointer"
              >
                Tampilkan Lebih Banyak ({filteredMasterTasksList.length - masterTaskVisibleCount} Master Task lagi)
              </button>
            )}
          </div>
        </div>
      )}

      {/* TAB 7: HARI LIBUR & KALENDER OPERASIONAL */}
      {adminTab === 'hari_libur' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-6 animate-in fade-in duration-150 text-xs">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-amber-100 rounded-2xl text-amber-800">
              <Coffee className="w-7 h-7" />
            </div>
            <div>
              <h3 className="font-bold text-base text-slate-900">
                Pengaturan Hari Libur, Tanggal Merah & Kalender Operasional
              </h3>
              <p className="text-slate-500">
                Nonaktifkan jadwal pekerjaan harian untuk tanggal merah, libur sekolah, cuti bersama, atau hari off.
              </p>
            </div>
          </div>

          {/* Feedback message */}
          {holidaySaveStatus && (
            <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xl font-bold flex items-center gap-2 animate-in fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>{holidaySaveStatus}</span>
            </div>
          )}

          {/* Control Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Toggle Hari Ini Libur */}
            <div className="p-5 rounded-2xl border border-slate-200/80 bg-slate-50/50 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-slate-900 text-sm">Status Hari Ini ({todayStr})</h4>
                  <p className="text-slate-500 text-[11px]">
                    Saklar darurat untuk menonaktifkan seluruh tugas harian hari ini.
                  </p>
                </div>
                <button
                  onClick={handleToggleHolidayToday}
                  className={`px-4 py-2 rounded-xl font-bold text-xs transition cursor-pointer shadow-xs ${
                    holidayConfig.isHolidayToday
                      ? 'bg-amber-500 hover:bg-amber-600 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  }`}
                >
                  {holidayConfig.isHolidayToday ? '🌴 Status: LIBUR' : '🏢 Status: AKTIF KERJA'}
                </button>
              </div>

              {holidayConfig.isHolidayToday && (
                <div className="pt-2">
                  <label className="block font-bold text-slate-700 mb-1">Alasan Libur Hari Ini:</label>
                  <input
                    type="text"
                    value={holidayConfig.holidayReason}
                    onChange={(e) => handleUpdateHolidayReason(e.target.value)}
                    placeholder="Contoh: Tanggal Merah / Libur Nasional / Cuti Bersama"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-medium focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              )}
            </div>

            {/* Weekend Automation Toggle */}
            <div className="p-5 rounded-2xl border border-slate-200/80 bg-slate-50/50 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h4 className="font-bold text-slate-900 text-sm">Jadwal Sabtu & Minggu Otomatis</h4>
                  <p className="text-slate-500 text-[11px]">
                    Nonaktifkan otomatis tugas <strong>Harian</strong> pada hari Sabtu & Minggu. Tugas <strong>Mingguan & Bulanan</strong> tetap aktif diisi.
                  </p>
                </div>
                <button
                  onClick={handleToggleWeekendOff}
                  className={`px-4 py-2 rounded-xl font-bold text-xs transition cursor-pointer shadow-xs shrink-0 ${
                    holidayConfig.autoWeekendOff
                      ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                      : 'bg-slate-300 text-slate-700 hover:bg-slate-400'
                  }`}
                >
                  {holidayConfig.autoWeekendOff ? '✓ Harian Nonaktif (Sabtu/Minggu)' : '✗ Masuk Manual'}
                </button>
              </div>
              <p className="text-slate-500 text-[11px]">
                Saat aktif, petugas tidak bisa mengisi tugas Harian dan tidak terkena pinalti missed task di akhir pekan, namun tetap bebas mengisi tugas Mingguan, Bulanan, Job Bareng, dan Inspeksi.
              </p>
            </div>
          </div>

          {/* Specific Disabled Dates List (Liburan Sekolah / Tanggal Merah Terjadwal) */}
          <div className="p-5 rounded-2xl border border-slate-200/80 bg-slate-50/50 space-y-4">
            <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <CalendarOff className="w-4 h-4 text-rose-500" />
              Daftar Tanggal Libur Terjadwal (Libur Sekolah / Hari Besar)
            </h4>

            {/* Add Date Input */}
            <div className="flex items-center gap-2 max-w-md">
              <input
                type="date"
                value={newHolidayDate}
                onChange={(e) => setNewHolidayDate(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-medium text-xs focus:ring-2 focus:ring-sky-500 flex-1"
              />
              <button
                onClick={handleAddDisabledDate}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs shadow-xs transition cursor-pointer shrink-0"
              >
                + Tambah Tanggal Libur
              </button>
            </div>

            {/* List of Disabled Dates */}
            <div className="flex flex-wrap gap-2 pt-1">
              {holidayConfig.disabledDates.length > 0 ? (
                holidayConfig.disabledDates.map((d) => (
                  <span
                    key={d}
                    className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl font-bold text-slate-800 text-xs flex items-center gap-2 shadow-xs"
                  >
                    <span>📅 {d}</span>
                    <button
                      onClick={() => handleRemoveDisabledDate(d)}
                      className="text-slate-400 hover:text-rose-600 transition cursor-pointer"
                      title="Hapus tanggal"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))
              ) : (
                <p className="text-slate-400 italic">Belum ada tanggal libur khusus yang ditambahkan.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 8: GOOGLE SHEETS & APPS SCRIPT 2-ARAH HUB */}
      {adminTab === 'google_sync' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-6 animate-in fade-in duration-150 text-xs">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-emerald-100 rounded-2xl text-emerald-800">
              <FileSpreadsheet className="w-7 h-7" />
            </div>
            <div>
              <h3 className="font-bold text-base text-slate-900">
                Integrasi 2-Arah Google Sheets & Google Apps Script (Tanpa Firebase)
              </h3>
              <p className="text-slate-500">
                Penyimpanan cloud resmi Unit Facility Management Lazuardi GCS dengan sinkronisasi 2-arah.
              </p>
            </div>
          </div>

          {/* Links Card */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <a
              href={syncConfig.sheetUrl}
              target="_blank"
              rel="noreferrer"
              className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 hover:bg-emerald-50 transition flex items-center justify-between group cursor-pointer"
            >
              <div>
                <span className="font-bold text-emerald-900 block text-sm">
                  Buka Google Sheet Lazuardi
                </span>
                <span className="text-[11px] text-emerald-700 font-mono">
                  ID: {syncConfig.sheetId}
                </span>
              </div>
              <ExternalLink className="w-4 h-4 text-emerald-600 group-hover:translate-x-0.5 transition" />
            </a>

            <a
              href={syncConfig.driveFolderUrl}
              target="_blank"
              rel="noreferrer"
              className="p-4 rounded-xl border border-blue-200 bg-blue-50/50 hover:bg-blue-50 transition flex items-center justify-between group cursor-pointer"
            >
              <div>
                <span className="font-bold text-blue-900 block text-sm">
                  Buka Folder Google Drive Bukti Foto
                </span>
                <span className="text-[11px] text-blue-700 font-mono">
                  ID: {syncConfig.driveFolderId}
                </span>
              </div>
              <ExternalLink className="w-4 h-4 text-blue-600 group-hover:translate-x-0.5 transition" />
            </a>
          </div>

          {/* Apps Script Web App URL Configuration */}
          <div className="p-5 bg-slate-50 rounded-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="font-bold text-slate-900 text-sm">
                  URL Web App Google Apps Script (Untuk Akses 2-Arah)
                </h4>
                <p className="text-slate-500 text-[11px]">
                  Masukkan URL Deployment Web App Apps Script untuk sinkronisasi otomatis tanpa batasan login Google.
                </p>
              </div>
              {webAppUrlSaved && (
                <span className="px-2.5 py-1 bg-emerald-100 text-emerald-800 rounded-lg font-bold text-[11px]">
                  ✓ URL Tersimpan
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={webAppUrlInput}
                onChange={(e) => setWebAppUrlInput(e.target.value)}
                placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono text-xs focus:ring-2 focus:ring-emerald-500"
              />
              <button
                onClick={handleSaveWebAppUrl}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold text-xs shadow-xs transition cursor-pointer shrink-0"
              >
                Simpan URL Web App
              </button>
            </div>
          </div>

          {/* 1-Click Copy Google Apps Script Code */}
          <div className="p-5 bg-indigo-50/60 border border-indigo-200/80 rounded-2xl space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="font-bold text-indigo-950 text-sm flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-indigo-600" />
                  Kode Google Apps Script (Code.gs) Siap Pakai
                </h4>
                <p className="text-indigo-800 text-[11px]">
                  Salin skrip ini ke menu <strong>Extensions &gt; Apps Script</strong> di Google Sheet Lazuardi GCS untuk mengaktifkan koneksi 2-arah.
                </p>
              </div>

              <button
                onClick={handleCopyScript}
                className={`px-4 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs shrink-0 ${
                  copiedScript
                    ? 'bg-emerald-600 text-white'
                    : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                }`}
              >
                {copiedScript ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Tersalin!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin Kode Code.gs</span>
                  </>
                )}
              </button>
            </div>

            {/* Instruction Steps */}
            <div className="p-3.5 bg-white rounded-xl border border-indigo-100 space-y-1.5 text-slate-700 text-[11px]">
              <span className="font-bold text-indigo-900 block text-xs">Langkah Deploy Web App di Google Sheet:</span>
              <ol className="list-decimal list-inside space-y-1 text-slate-600">
                <li>Buka Google Sheet Lazuardi GCS, klik menu <strong>Extensions &gt; Apps Script</strong>.</li>
                <li>Hapus kode default di file <code>Code.gs</code> lalu <strong>Paste (Tempel)</strong> kode yang sudah disalin di atas.</li>
                <li>Klik tombol <strong>Deploy &gt; New deployment</strong> di kanan atas.</li>
                <li>Pilih type: <strong>Web app</strong>. Pada "Execute as": <strong>Me</strong>, dan "Who has access": <strong>Anyone</strong>.</li>
                <li>Klik <strong>Deploy</strong>, lalu salin Web App URL ke kotak input di atas dan klik <strong>Simpan URL</strong>.</li>
              </ol>
            </div>
          </div>

          {/* PANDUAN & ALAT KONVERSI FOTO GOOGLE DRIVE KE GOOGLE SHEET */}
          <div className="p-5 bg-gradient-to-br from-sky-50 to-blue-50/60 border border-sky-200 rounded-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-sky-600 text-white rounded-xl shadow-xs">
                  <ImageIcon className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                    <span>Panduan & Alat Format Foto Google Drive ke Google Sheet</span>
                    <span className="px-2 py-0.5 rounded-md bg-sky-100 text-sky-800 text-[10px] font-bold">
                      Format Otomatis
                    </span>
                  </h4>
                  <p className="text-slate-600 text-[11px]">
                    Agar foto terbaca lancar dan tidak membebani limit karakter sel Google Sheets, sistem menyimpan link Google Drive dan otomatis mengonversinya menjadi gambar pratinjau langsung.
                  </p>
                </div>
              </div>
            </div>

            {/* Explanation Steps */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-slate-700 text-[11px]">
              <div className="p-3 bg-white rounded-xl border border-sky-100 space-y-1">
                <span className="font-bold text-sky-900 block">1. Otomatisasi Apps Script</span>
                <p className="text-slate-600">
                  Saat petugas mengambil foto live di aplikasi, Apps Script langsung mengunggah file ke Google Drive resmi FM dan menyimpan URL Drive ke Google Sheet secara otomatis.
                </p>
              </div>

              <div className="p-3 bg-white rounded-xl border border-sky-100 space-y-1">
                <span className="font-bold text-sky-900 block">2. Input Manual ke Sheet</span>
                <p className="text-slate-600">
                  Jika memasukkan foto SOP Master Task ke Google Sheet manual, paste link Google Drive apa saja (contoh: <code>https://drive.google.com/file/d/ID/view</code>).
                </p>
              </div>

              <div className="p-3 bg-white rounded-xl border border-sky-100 space-y-1">
                <span className="font-bold text-sky-900 block">3. Izin Berbagi (Share)</span>
                <p className="text-slate-600">
                  Pastikan folder Google Drive disetel ke <strong>"Siapa saja yang memiliki link / Anyone with the link"</strong> (Viewer) agar gambar dapat tampil langsung di aplikasi.
                </p>
              </div>
            </div>

            {/* Interactive Live URL Tester & Converter */}
            <div className="p-4 bg-white rounded-xl border border-sky-200 space-y-3">
              <span className="font-bold text-slate-900 text-xs block">
                🧪 Uji & Konversi Link Foto Google Drive:
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={driveTestUrl}
                  onChange={(e) => setDriveTestUrl(e.target.value)}
                  placeholder="Paste URL Google Drive (contoh: https://drive.google.com/file/d/1MURpjYWL.../view)"
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono text-xs focus:ring-2 focus:ring-sky-500"
                />
                <button
                  type="button"
                  onClick={handleTestDriveUrl}
                  className="px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-xl font-bold text-xs shadow-xs transition cursor-pointer shrink-0"
                >
                  Uji & Pratinjau
                </button>
              </div>

              {driveTestResult && (
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2 animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800 text-[11px]">
                      Hasil Konversi Link Foto:
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        driveTestResult.isValid
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {driveTestResult.isValid ? '✓ ID Drive Terdeteksi' : 'Periksa Format URL'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                    <div className="space-y-1 text-[11px] text-slate-600 font-mono break-all">
                      <div>
                        <span className="text-slate-400 font-sans font-semibold">URL Gambar Langsung:</span>
                        <div className="p-1.5 bg-white rounded border border-slate-200 text-sky-800 text-[10px] select-all">
                          {driveTestResult.formatted}
                        </div>
                      </div>
                      <div>
                        <a
                          href={driveTestResult.viewLink}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sky-600 hover:text-sky-800 font-sans font-bold flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" /> Buka Halaman Google Drive
                        </a>
                      </div>
                    </div>

                    <div className="flex justify-center bg-slate-900 p-2 rounded-xl border border-slate-800">
                      <img
                        src={driveTestResult.formatted}
                        alt="Test Preview"
                        className="max-h-28 object-contain rounded-lg"
                        onError={(e) => {
                          (e.target as HTMLElement).style.display = 'none';
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Sync Trigger Actions */}
          <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
            <div className="flex justify-between items-center">
              <span className="font-bold text-slate-800">Status Sinkronisasi Saat Ini:</span>
              <span className="text-emerald-700 font-bold bg-emerald-100 px-2 py-0.5 rounded-full">
                {syncConfig.lastSyncTime
                  ? `Terakhir: ${new Date(syncConfig.lastSyncTime).toLocaleTimeString('id-ID')} WIB`
                  : 'Siap'}
              </span>
            </div>
            <p className="text-slate-600">
              Aplikasi mendukung sinkronisasi langsung 2-arah (Push & Pull) ke sheet <code>Users</code>, <code>MasterTask</code>, <code>TaskLogs</code>, <code>JobBareng</code>, dan <code>DinasRequests</code>.
            </p>
            <button
              onClick={onTriggerSync}
              className="py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold flex items-center gap-2 shadow-xs transition cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Sinkronkan Sekarang (Push & Pull Data 2-Arah)</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB: WORK ORDER POHON & ROLLING PIKET MASJID */}
      {adminTab === 'pohon_masjid' && (
        <div className="space-y-5 animate-in fade-in duration-150">
          <MasjidRollingCard activeUser={activeUser} />
          <TreeWorkOrderView activeUser={activeUser} />
        </div>
      )}

      {/* CREATE JOB BARENG MODAL */}
      {isCreatingJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white border border-slate-200/80 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl space-y-0 text-xs">
            <div className="flex justify-between items-center px-5 py-4 bg-slate-900 border-b border-slate-800 text-white">
              <h3 className="font-bold text-sm text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400" />
                Buat Job Bareng Mendadak
              </h3>
              <button
                onClick={() => setIsCreatingJob(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveJobBareng} className="p-5 space-y-3.5">
              {/* Partisi Jenis Pekerjaan: Job Bareng vs Insidental */}
              <div className="space-y-1.5">
                <label className="block font-bold text-slate-800 text-xs">
                  Partisi Jenis Pekerjaan:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setJbTaskType('job_bareng')}
                    className={`py-2 px-3 rounded-xl border font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer ${
                      jbTaskType === 'job_bareng'
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    <span>Job Bareng Tim</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setJbTaskType('insidental')}
                    className={`py-2 px-3 rounded-xl border font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer ${
                      jbTaskType === 'insidental'
                        ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5 text-amber-300" />
                    <span>Insidental (Pohon Tumbang dll)</span>
                  </button>
                </div>
              </div>

              {/* Kategori Insidental jika dipilih */}
              {jbTaskType === 'insidental' && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-1.5 animate-in fade-in duration-150">
                  <label className="block font-bold text-rose-900 text-xs">
                    Kategori Kejadian Insidental:
                  </label>
                  <select
                    value={jbIncidentCategory}
                    onChange={(e) => setJbIncidentCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-rose-300 bg-white font-semibold text-xs text-rose-950 focus:ring-2 focus:ring-rose-500"
                  >
                    <option value="Pohon Tumbang / Dahan Patah">🌳 Pohon Tumbang / Dahan Patah</option>
                    <option value="Saluran Air / Selokan Tersumbat">💧 Saluran Air / Selokan Tersumbat</option>
                    <option value="Kebocoran / Genangan Air">🌊 Kebocoran / Genangan Air</option>
                    <option value="Sampah Menumpuk / Daun Lebat">🍂 Sampah Menumpuk / Daun Lebat</option>
                    <option value="Kerusakan Taman / Area Luar">🌿 Kerusakan Taman / Pagar / Fasilitas</option>
                    <option value="Kebutuhan Event Mendadak">🎪 Kebutuhan Event / Acara Mendadak</option>
                    <option value="Lainnya">⚠️ Kejadian Darurat Lainnya</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Judul Pekerjaan {jbTaskType === 'insidental' ? 'Insidental' : 'Job Bareng'}:
                </label>
                <input
                  type="text"
                  required
                  value={jbTitle}
                  onChange={(e) => setJbTitle(e.target.value)}
                  placeholder={
                    jbTaskType === 'insidental'
                      ? 'Contoh: Pembersihan Pohon Tumbang di Area Pos 1 Menghalangi Akses'
                      : 'Contoh: Kerja Bakti Bersih Area Lapangan & Panggung Acara'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Deskripsi & Instruksi:
                </label>
                <textarea
                  rows={2}
                  value={jbDescription}
                  onChange={(e) => setJbDescription(e.target.value)}
                  placeholder="Jelaskan kebutuhan pekerjaan dan arahan pengerjaan..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-sky-500 text-slate-800"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Divisi Pelaksana:</label>
                  <select
                    value={jbDivision}
                    onChange={(e) => setJbDivision(e.target.value as 'OB' | 'PLH' | 'Semua')}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-medium focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="Semua">🌐 Semua Divisi</option>
                    <option value="OB">🧹 Divisi OB</option>
                    <option value="PLH">🌿 Divisi PLH</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Target Unit:</label>
                  <select
                    value={jbUnit}
                    onChange={(e) => setJbUnit(e.target.value as UnitType)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-medium focus:ring-2 focus:ring-sky-500"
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
                  <label className="block font-bold text-slate-700 mb-1">Target Waktu:</label>
                  <input
                    type="text"
                    value={jbTime}
                    onChange={(e) => setJbTime(e.target.value)}
                    placeholder="13:00 - 15:30 WIB"
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-slate-700">Lokasi / Area Pengerjaan:</label>
                  {jbDivision === 'PLH' && (
                    <span className="text-[10px] text-emerald-700 font-bold">5 Area Luar PLH</span>
                  )}
                </div>
                <input
                  type="text"
                  value={jbArea}
                  onChange={(e) => setJbArea(e.target.value)}
                  placeholder="Lapangan Utama / Area Pos 1 / Kolam Renang..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500"
                />

                {/* Quick Chips for 5 PLH Areas */}
                {(jbDivision === 'PLH' || jbDivision === 'Semua') && (
                  <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                    <span className="text-[10px] font-bold text-slate-500">Pilih Cepat Area PLH:</span>
                    {PLH_AREAS.map((area) => (
                      <button
                        key={area}
                        type="button"
                        onClick={() => setJbArea(area)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition cursor-pointer ${
                          jbArea === area
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                        }`}
                      >
                        {area}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Target Penugasan: Semua User vs Pilih Beberapa User */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <label className="block font-bold text-slate-800">Target Petugas Pelaksana:</label>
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
                    Semua Petugas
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
                    Pilih Petugas Khusus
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
                            const staffList = allUsers
                              .filter((u) => u.status === 'Aktif' && (u.role === 'user' || u.role === 'kordinator'))
                              .filter((u) => jbDivision === 'Semua' || (u.division || 'OB') === jbDivision)
                              .filter((u) => jbUnit === 'Semua Unit' || u.unit === jbUnit || u.unit === 'Semua Unit')
                              .map((u) => u.id);
                            setJbSelectedUserIds(staffList);
                          }}
                          className="text-sky-600 hover:underline font-bold"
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
                      {allUsers
                        .filter((u) => u.status === 'Aktif' && (u.role === 'user' || u.role === 'kordinator'))
                        .filter((u) => jbDivision === 'Semua' || (u.division || 'OB') === jbDivision)
                        .filter((u) => jbUnit === 'Semua Unit' || u.unit === jbUnit || u.unit === 'Semua Unit')
                        .map((u) => {
                          const isChecked = jbSelectedUserIds.includes(u.id);
                          return (
                            <label
                              key={u.id}
                              className={`flex items-center gap-2 p-1.5 rounded-lg border text-xs cursor-pointer transition ${
                                isChecked
                                  ? 'bg-sky-50 border-sky-300 font-bold text-sky-900'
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
                                className="rounded text-sky-600 focus:ring-sky-500"
                              />
                              <span className="truncate">{u.name}</span>
                              <span className="text-[10px] text-slate-400 font-normal ml-auto">
                                {u.division || 'OB'} • Unit {u.unit}
                              </span>
                            </label>
                          );
                        })}
                    </div>
                  </div>
                )}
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
                  className="flex-2 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold shadow-md transition cursor-pointer"
                >
                  Publikasikan Job Bareng
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD / EDIT MASTER TASK MODAL */}
      {(isAddingTask || isEditingTaskModal) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white border border-slate-200/80 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl space-y-0 text-xs">
            <div className="flex justify-between items-center px-5 py-4 bg-slate-900 border-b border-slate-800 text-white">
              <h3 className="font-bold text-sm text-white flex items-center gap-2">
                <Building2 className="w-4 h-4 text-emerald-400" />
                {editingTask ? 'Edit Master Task Standar Kebersihan' : 'Tambah Master Task Standar Kebersihan'}
              </h3>
              <button
                onClick={() => {
                  setIsAddingTask(false);
                  setIsEditingTaskModal(false);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMasterTask} className="p-5 space-y-3.5">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Judul Pekerjaan Standar Kebersihan:
                </label>
                <input
                  type="text"
                  required
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="Contoh: Pembersihan & Sanitasi Toilet Pagi"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Divisi:</label>
                  <select
                    value={taskDivision}
                    onChange={(e) => setTaskDivision(e.target.value as 'OB' | 'PLH')}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-medium focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="OB">🧹 Divisi OB</option>
                    <option value="PLH">🌿 Divisi PLH</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Kategori:</label>
                  <select
                    value={taskCategory}
                    onChange={(e) => setTaskCategory(e.target.value as any)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-medium focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="Harian">Harian</option>
                    <option value="Mingguan">Mingguan (Reset Senin)</option>
                    <option value="Bulanan">Bulanan (Reset Tgl 1)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Waktu:</label>
                  <select
                    value={taskTiming}
                    onChange={(e) => setTaskTiming(e.target.value as any)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-medium focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="pre_readiness">Pre-Readiness (00-09)</option>
                    <option value="clock_out">Clock Out (09-23)</option>
                    <option value="anytime">Fleksibel (24 Jam)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Unit Target:</label>
                  <select
                    value={taskUnit}
                    onChange={(e) => setTaskUnit(e.target.value as UnitType)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-medium focus:ring-2 focus:ring-sky-500"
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
                  <label className="block font-bold text-slate-700 mb-1">Area / Ruangan:</label>
                  <input
                    type="text"
                    value={taskArea}
                    onChange={(e) => setTaskArea(e.target.value)}
                    placeholder="Toilet, Kelas, Lobby..."
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Penanggung Jawab / Assignee Staff:
                </label>
                <div className="space-y-1.5">
                  <select
                    value={taskAssignee}
                    onChange={(e) => setTaskAssignee(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-semibold focus:ring-2 focus:ring-sky-500 text-slate-800"
                  >
                    <option value="Semua Petugas">👥 Semua Petugas (Tugas Bersama Unit)</option>
                    <optgroup label="Staff Khusus (Pilih Salah Satu)">
                      {allUsers
                        .filter((u) => u.role === 'user' && u.status === 'Aktif')
                        .map((u) => (
                          <option key={u.id} value={u.name}>
                            👤 {u.name} (Unit {u.unit})
                          </option>
                        ))}
                    </optgroup>
                  </select>
                  <input
                    type="text"
                    value={taskAssignee}
                    onChange={(e) => setTaskAssignee(e.target.value)}
                    placeholder="Ketik nama staff atau 'Semua Petugas'..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px] focus:ring-1 focus:ring-sky-500"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Instruksi Langkah Standar Kebersihan (1 baris per langkah):
                </label>
                <textarea
                  rows={3}
                  value={taskInstructionsText}
                  onChange={(e) => setTaskInstructionsText(e.target.value)}
                  placeholder="Sapu dari sudut ruangan&#10;Lap meja dan papan tulis&#10;Keringkan lantai..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 text-slate-800"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Link / URL Foto Contoh Standar Kebersihan (Opsional):
                </label>
                <input
                  type="url"
                  value={taskStandardPhotoUrl}
                  onChange={(e) => setTaskStandardPhotoUrl(e.target.value)}
                  placeholder="https://drive.google.com/... atau link gambar Standar Kebersihan"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 text-slate-800 text-xs"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Contoh foto standar kebersihan untuk acuan staff OB/OG di aplikasi.
                </p>
                {taskStandardPhotoUrl && (
                  <div className="mt-2 p-2 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-3">
                    <img
                      src={formatGoogleDriveImageUrl(taskStandardPhotoUrl)}
                      alt="Standar Kebersihan Preview"
                      className="w-12 h-12 object-cover rounded-lg border border-slate-300"
                      onError={(e) => {
                        (e.target as HTMLElement).style.display = 'none';
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <span className="text-[11px] font-bold text-emerald-800 block truncate">
                        ✓ Link Foto Standar Kebersihan Terdeteksi
                      </span>
                      <a
                        href={taskStandardPhotoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[10px] text-sky-600 hover:underline inline-flex items-center gap-1"
                      >
                        Buka Foto di Tab Baru ↗
                      </a>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-1 border-t border-slate-100">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="chkIsActive"
                    checked={taskIsActive}
                    onChange={(e) => setTaskIsActive(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 rounded"
                  />
                  <label htmlFor="chkIsActive" className="font-bold text-slate-800 flex items-center gap-1.5">
                    <span>Status Task Aktif (Muncul di Checklist Harian Staff)</span>
                    <span className={`px-2 py-0.2 rounded-md text-[10px] font-bold ${taskIsActive ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                      {taskIsActive ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="chkPhoto"
                    checked={taskPhotoRequired}
                    onChange={(e) => setTaskPhotoRequired(e.target.checked)}
                    className="w-4 h-4 accent-sky-600 rounded"
                  />
                  <label htmlFor="chkPhoto" className="font-bold text-slate-700">
                    Wajib Lampirkan Foto Bukti Live Kamera
                  </label>
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingTask(false);
                    setIsEditingTaskModal(false);
                  }}
                  className="flex-1 py-2.5 rounded-xl border border-slate-300 font-bold hover:bg-slate-100 transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-2 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold shadow-md transition cursor-pointer"
                >
                  Simpan Master Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD USER MODAL */}
      {isAddingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white border border-slate-200/80 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl space-y-0 text-xs">
            <div className="flex justify-between items-center px-5 py-4 bg-slate-900 border-b border-slate-800 text-white">
              <h3 className="font-bold text-sm text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-sky-400" />
                Tambah Staff OB / PLH Baru
              </h3>
              <button
                onClick={() => setIsAddingUser(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveNewUser} className="p-5 space-y-3.5">
              {/* Presets */}
              <div>
                <label className="block font-bold text-slate-700 mb-1 text-[11px]">Template Cepat:</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setNewUserDivision('PLH');
                      setNewUserRole('user');
                      setNewUserUnit('Semua Unit');
                      setNewUserAssignedArea('Area Pos 1');
                    }}
                    className="p-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-900 font-bold text-[10px] text-center hover:bg-emerald-100"
                  >
                    🌿 + Preset Staff PLH
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewUserDivision('PLH');
                      setNewUserRole('kordinator');
                      setNewUserUnit('Semua Unit');
                      setNewUserAssignedArea('Semua Area (Supervisi)');
                    }}
                    className="p-1.5 rounded-lg border border-emerald-400 bg-emerald-100 text-emerald-950 font-bold text-[10px] text-center hover:bg-emerald-200"
                  >
                    ⭐ + Preset Kord PLH
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewUserDivision('OB');
                      setNewUserRole('user');
                      setNewUserUnit('SD');
                    }}
                    className="p-1.5 rounded-lg border border-sky-300 bg-sky-50 text-sky-900 font-bold text-[10px] text-center hover:bg-sky-100"
                  >
                    🧹 + Preset Staff OB
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewUserDivision('OB');
                      setNewUserRole('kordinator');
                      setNewUserUnit('Ar Razi');
                    }}
                    className="p-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 font-bold text-[10px] text-center hover:bg-amber-100"
                  >
                    👑 + Preset Kord OB
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Nama Lengkap:</label>
                <input
                  type="text"
                  required
                  value={newUserName}
                  onChange={(e) => {
                    setNewUserName(e.target.value);
                    if (!newUserUsername) {
                      const auto = e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 14);
                      setNewUserUsername(newUserDivision === 'PLH' ? `${auto}_plh` : auto);
                    }
                  }}
                  placeholder="Contoh: Sukardi (PLH) atau Ahmad Fauzi (OB)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Username Login:</label>
                <input
                  type="text"
                  required
                  value={newUserUsername}
                  onChange={(e) => setNewUserUsername(e.target.value.toLowerCase().trim())}
                  placeholder="sukardi_plh"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 font-mono"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Divisi:</label>
                  <select
                    value={newUserDivision}
                    onChange={(e) => {
                      const div = e.target.value as 'OB' | 'PLH';
                      setNewUserDivision(div);
                      if (div === 'PLH') {
                        setNewUserUnit('Semua Unit');
                        setNewUserAssignedArea('Area Pos 1');
                      }
                    }}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-medium focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="OB">🧹 OB</option>
                    <option value="PLH">🌿 PLH</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Role:</label>
                  <select
                    value={newUserRole}
                    onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-medium focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="user">Staff</option>
                    <option value="kordinator">Kordinator</option>
                    <option value="admin">Admin FM</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Unit Kerja:</label>
                  <select
                    value={newUserUnit}
                    onChange={(e) => {
                      const selUnit = e.target.value as UnitType;
                      setNewUserUnit(selUnit);
                      if (newUserDivision === 'PLH') {
                        setNewUserAssignedArea(normalizePlhArea(selUnit));
                      }
                    }}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-medium focus:ring-2 focus:ring-sky-500"
                  >
                    {newUserDivision === 'PLH' ? (
                      <>
                        <option value="Pos 1">Pos 1</option>
                        <option value="Pos 2">Pos 2</option>
                        <option value="Area Kolam Renang">Area Kolam Renang</option>
                        <option value="Area Ex Minifarm">Area Ex Minifarm</option>
                        <option value="Area Khaldun">Area Khaldun</option>
                        <option value="Semua Unit">Semua Unit</option>
                      </>
                    ) : (
                      <>
                        <option value="TK">TK</option>
                        <option value="SD">SD</option>
                        <option value="SMP">SMP</option>
                        <option value="Pelangi Direktorat">Pelangi</option>
                        <option value="Ar Razi">Ar Razi</option>
                        <option value="Khaldun">Khaldun</option>
                        <option value="Semua Unit">Semua</option>
                      </>
                    )}
                  </select>
                </div>
              </div>

              {newUserDivision === 'PLH' && (
                <div>
                  <label className="block font-bold text-emerald-800 mb-1">Wilayah Penugasan Khusus PLH:</label>
                  <select
                    value={newUserAssignedArea}
                    onChange={(e) => setNewUserAssignedArea(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50/70 text-emerald-950 font-bold focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="Area Pos 1">Area Pos 1 (Pintu Masuk)</option>
                    <option value="Area Pos 2">Area Pos 2 (Gerbang Belakang)</option>
                    <option value="Area Khaldun">Area Khaldun</option>
                    <option value="Area Ex Minifarm">Area Ex Minifarm</option>
                    <option value="Area Kolam Renang">Area Kolam Renang</option>
                    <option value="Area Lapangan Utama">Area Lapangan Utama</option>
                    <option value="Semua Area (Supervisi)">Semua Area (Supervisi Kordinator)</option>
                  </select>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddingUser(false)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-300 font-bold hover:bg-slate-100 transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-2 py-2.5 rounded-xl bg-slate-900 text-white font-bold shadow-md hover:bg-slate-800 transition cursor-pointer"
                >
                  Simpan Staff
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit / Fix Task Log Modal */}
      {editingLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white border border-slate-200/80 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl space-y-0 text-xs">
            <div className="flex justify-between items-center px-5 py-4 bg-slate-900 border-b border-slate-800 text-white">
              <div>
                <h3 className="font-bold text-sm text-white flex items-center gap-2">
                  <Edit2 className="w-4 h-4 text-sky-400" />
                  Perbaiki Data Log & Bukti Foto
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {editingLog.userName} • Unit {editingLog.unit} • {editingLog.date}
                </p>
              </div>
              <button
                onClick={() => setEditingLog(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditedLog} className="p-5 space-y-3.5 max-h-[80vh] overflow-y-auto">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">Pekerjaan:</span>
                <p className="font-bold text-slate-900 text-xs">{editingLog.taskTitle}</p>
                <div className="flex items-center gap-2 text-[11px] text-slate-500">
                  <span>Kategori: {editingLog.category}</span>
                  <span>•</span>
                  <span>Waktu: {editingLog.timingType}</span>
                </div>
              </div>

              {/* Status */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Status Pengerjaan:</label>
                  <select
                    value={editLogStatus}
                    onChange={(e) => setEditLogStatus(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-semibold focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="Selesai">✅ Selesai</option>
                    <option value="Terlambat">⚠️ Terlambat</option>
                    <option value="Tidak Selesai">❌ Tidak Selesai</option>
                    <option value="Pending">⏳ Pending</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Status Keterlambatan:</label>
                  <select
                    value={editLogIsLate ? 'ya' : 'tidak'}
                    onChange={(e) => setEditLogIsLate(e.target.value === 'ya')}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-semibold focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="tidak">Tepat Waktu (Tidak Telat)</option>
                    <option value="ya">Terlambat (Late)</option>
                  </select>
                </div>
              </div>

              {/* Alasan Telat */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Alasan Keterlambatan (Late Reason):
                </label>
                <input
                  type="text"
                  value={editLogLateReason}
                  onChange={(e) => setEditLogLateReason(e.target.value)}
                  placeholder="Contoh: Ban motor bocor di jalan / Hujan deras..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 font-medium"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  Alasan ini akan tersimpan di riwayat aplikasi dan disinkronkan ke kolom Alasan Telat di Google Sheets.
                </p>
              </div>

              {/* Bukti Foto Live & Perbaikan */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <label className="block font-bold text-slate-700">
                  Bukti Foto Live (URL / Upload Foto Baru):
                </label>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={editLogPhotoUrl}
                    onChange={(e) => setEditLogPhotoUrl(e.target.value)}
                    placeholder="https://drive.google.com/... atau data URL foto"
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 text-[11px]"
                  />
                  <label className="px-3 py-2 rounded-xl bg-sky-50 text-sky-700 hover:bg-sky-100 border border-sky-200 font-bold flex items-center gap-1 cursor-pointer transition">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                {isUploadingPhoto && (
                  <p className="text-[11px] text-sky-600 animate-pulse font-semibold">
                    Sedang memproses foto baru...
                  </p>
                )}

                {editLogPhotoUrl && (
                  <div className="p-2 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-3">
                    <img
                      src={formatGoogleDriveImageUrl(editLogPhotoUrl)}
                      alt="Preview Bukti"
                      className="w-14 h-14 object-cover rounded-lg border border-slate-300 bg-slate-100 shrink-0"
                      onError={(e) => {
                        (e.target as HTMLElement).style.display = 'none';
                      }}
                    />
                    <div className="flex-1 min-w-0">
                      <span className="text-[11px] font-bold text-emerald-800 block truncate">
                        ✓ Foto bukti terpasang
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditLogPhotoUrl('')}
                        className="text-[10px] text-rose-600 hover:underline font-semibold"
                      >
                        Hapus Foto
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Catatan Tambahan */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Catatan Tambahan:</label>
                <input
                  type="text"
                  value={editLogNotes}
                  onChange={(e) => setEditLogNotes(e.target.value)}
                  placeholder="Catatan dari staff atau admin..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 text-xs"
                />
              </div>

              {/* Evaluasi / Nilai Kordinator */}
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nilai Kordinator (1-4):</label>
                  <select
                    value={editLogKordScore !== undefined ? editLogKordScore : ''}
                    onChange={(e) => setEditLogKordScore(e.target.value ? Number(e.target.value) : undefined)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-medium focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="">Belum Dinilai (-)</option>
                    <option value="1">⭐ 1 (Kurang)</option>
                    <option value="2">⭐ 2 (Cukup)</option>
                    <option value="3">⭐ 3 (Baik)</option>
                    <option value="4">⭐ 4 (Sangat Baik)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Catatan Evaluasi:</label>
                  <input
                    type="text"
                    value={editLogKordNotes}
                    onChange={(e) => setEditLogKordNotes(e.target.value)}
                    placeholder="Masukan kordinator..."
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 text-xs"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingLog(null)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-300 font-bold hover:bg-slate-100 transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-2 py-2.5 rounded-xl bg-slate-900 text-white font-bold shadow-md hover:bg-slate-800 transition cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4 text-emerald-400" />
                  <span>Simpan Perubahan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Photo Preview Modal with Google Drive quick link and direct fallback */}
      {photoPreview && (
        <div
          onClick={() => setPhotoPreview(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs cursor-pointer animate-in fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-lg w-full bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl p-4 space-y-3 cursor-default"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                📷 Bukti Foto Live Watermark
              </span>
              <button
                onClick={() => setPhotoPreview(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative rounded-xl overflow-hidden bg-black/40 min-h-[200px] flex items-center justify-center">
              <img
                src={formatGoogleDriveImageUrl(photoPreview)}
                alt="Proof"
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
                className="flex-col items-center justify-center p-6 text-center text-slate-300 space-y-2"
              >
                <AlertTriangle className="w-8 h-8 text-amber-400" />
                <p className="text-xs font-medium">
                  Pratinjau langsung tidak dapat dimuat di browser ini (misal file tersimpan di Google Drive dengan akses privat atau URL eksternal).
                </p>
                <a
                  href={getGoogleDriveViewLink(photoPreview)}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs inline-flex items-center gap-1.5 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Buka Gambar di Tab Baru
                </a>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <a
                  href={getGoogleDriveViewLink(photoPreview)}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 bg-sky-600/30 border border-sky-500/50 hover:bg-sky-600/50 text-sky-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka Link Foto ↗</span>
                </a>

                <a
                  href={syncConfig.driveFolderUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 bg-blue-600/30 border border-blue-500/50 hover:bg-blue-600/50 text-blue-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Folder className="w-3.5 h-3.5" />
                  <span>Folder Drive</span>
                </a>
              </div>

              <button
                onClick={() => setPhotoPreview(null)}
                className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold transition cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Filter Unduh PDF Admin Terpadu (Pilih Konten & Periode Harian / Mingguan / Bulanan / Semua Waktu) */}
      <WorkOrderPdfFilterModal
        isOpen={showWoPdfModal}
        onClose={() => setShowWoPdfModal(false)}
        allUsers={allUsers}
        onRefreshFromStorage={onRefreshFromStorage}
        initialDivision={selectedDivisionFilter}
        lockedDivision={isKepalaUnit ? 'OB' : undefined}
        initialUnit={selectedUnitFilter}
        lockedUnit={kepalaUnitLockedUnit || undefined}
        initialStatus={selectedStatusFilter}
        initialStaffName={selectedUserFilter !== 'Semua' ? selectedUserFilter : undefined}
        initialStartDate={startDate}
        initialEndDate={endDate}
        initialPeriodType={
          pdfInitialPeriodOverride
            ? pdfInitialPeriodOverride
            : dateFilterMode === 'all'
            ? 'all'
            : dateFilterMode === 'month'
            ? 'monthly'
            : dateFilterMode === 'week' || dateFilterMode === '7days' || dateFilterMode === 'custom'
            ? 'weekly'
            : 'daily'
        }
        enableSectionSelection={true}
        initialSections={pdfInitialSections}
        generatedByName={activeUser.name}
        isKepalaUnit={isKepalaUnit}
      />
    </div>
  );
};
