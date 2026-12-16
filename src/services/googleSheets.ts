import { StorageService, parseSafeTimestamp } from './storage';
import { getCachedAccessToken } from './auth';
import {
  User,
  UserRole,
  UnitType,
  MasterTask,
  TaskLog,
  JobBareng,
  DinasRequest,
  PeerInspection,
  WeeklyScore,
  TreeWorkOrder,
  AdhocDailyTask,
  normalizePlhArea,
} from '../types';
import { parseInstructionSteps } from '../utils/instructionHelper';
import { normalizeDateString, getJakartaDateString } from '../utils/dateHelper';
import { extractGoogleDriveFileId } from '../utils/driveHelper';

const SPREADSHEET_ID = '1McKt_ubKY3NmUivMTgep2C6tipg34rq51FZRVbVhtXU';
const DRIVE_FOLDER_ID = '1MURpjYWLXdg8mOtjO2ucl2tESHYVWfZO';

export interface SyncResult {
  success: boolean;
  message: string;
  timestamp: string;
}

// Convert base64 dataURL to Blob for upload
function dataURLtoBlob(dataurl: string): Blob {
  const arr = dataurl.split(',');
  const mime = arr[0].match(/:(.*?);/)?.[1] || 'image/jpeg';
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new Blob([u8arr], { type: mime });
}

export const GOOGLE_APPS_SCRIPT_CODE = `/**
 * =========================================================================
 * GOOGLE APPS SCRIPT: LAZUARDI FM 2-WAY SYNC & AUTO DATABASE SETUP
 * =========================================================================
 * 
 * PANDUAN CEPAT (1 MENIT):
 * 1. Buka Google Spreadsheet Lazuardi GCS:
 *    https://docs.google.com/spreadsheets/d/1McKt_ubKY3NmUivMTgep2C6tipg34rq51FZRVbVhtXU/edit
 * 2. Di menu atas spreadsheet, klik: Ekstensi (Extensions) > Apps Script
 * 3. Hapus semua teks bawaan di "Code.gs", lalu Paste (Tempel) SELURUH kode di bawah ini.
 * 4. Klik ikon "Simpan" (Save 💾).
 * 5. Klik fungsi "setupDatabase" di dropdown atas lalu klik tombol "Run" (Jalankan)
 *    -> Ini akan OTOMATIS membuat seluruh Sheet, Kolom, Password, dan Standar Kebersihan Master Task Lazuardi!
 * 6. Untuk menghubungkan ke Web App:
 *    - Klik tombol biru "Deploy" (Terapkan) di kanan atas > "New deployment" (Penerapan baru)
 *    - Pilih jenis: "Web app" (Aplikasi web)
 *    - Execute as: Me (Email Anda)
 *    - Who has access: Anyone (Siapa saja)  <-- PENTING!
 *    - Klik "Deploy" > Berikan Izin Akun Google Anda > Salin "Web app URL"
 *    - Tempelkan URL tersebut ke menu Pengaturan Sinkronisasi di aplikasi Lazuardi FM.
 */

var SPREADSHEET_ID = "1McKt_ubKY3NmUivMTgep2C6tipg34rq51FZRVbVhtXU";
var DRIVE_FOLDER_ID = "1MURpjYWLXdg8mOtjO2ucl2tESHYVWfZO";

// Helper output JSON yang aman dan kompatibel
function jsonOutput(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// Menu kustom otomatis di Google Sheet saat dibuka
function onOpen() {
  try {
    var ui = SpreadsheetApp.getUi();
    ui.createMenu("🏢 Lazuardi FM")
      .addItem("🚀 Setup / Reset Database Otomatis", "setupDatabase")
      .addSeparator()
      .addItem("🖼️ Konversi Foto Base64 di Sheet ke Link Google Drive", "convertExistingBase64PhotosToDrive")
      .addItem("📥 Cek Status & Jumlah Data", "checkDatabaseStats")
      .addItem("🧹 Bersihkan Baris Kosong", "cleanupEmptyRows")
      .addToUi();
  } catch (e) {
    // Non-UI context
  }
}

// Helper: Simpan Base64 ke Google Drive dan kembalikan link publik view
function saveBase64ImageToDrive(base64Str, filename) {
  if (!base64Str || typeof base64Str !== "string") return "";
  var str = base64Str.trim();
  if (str.indexOf("http://") === 0 || str.indexOf("https://") === 0) {
    return str; // Sudah berupa URL Drive
  }
  if (str.indexOf("data:image") === -1 && str.length < 200) {
    return str;
  }
  try {
    var folder = null;
    try {
      if (DRIVE_FOLDER_ID && DRIVE_FOLDER_ID.length > 5) {
        folder = DriveApp.getFolderById(DRIVE_FOLDER_ID);
      }
    } catch (eFolder) {
      folder = null;
    }

    if (!folder) {
      try {
        var folders = DriveApp.getFoldersByName("Lazuardi FM - Foto Bukti Pekerjaan");
        folder = folders.hasNext() ? folders.next() : DriveApp.createFolder("Lazuardi FM - Foto Bukti Pekerjaan");
      } catch (eFolder2) {
        folder = DriveApp.getRootFolder();
      }
    }
    
    var cleanBase64 = str;
    if (cleanBase64.indexOf(",") > -1) {
      cleanBase64 = cleanBase64.split(",")[1];
    }
    var decodedBytes = Utilities.base64Decode(cleanBase64);
    var fn = filename || ("bukti_" + (new Date().getTime()) + ".jpg");
    var blob = Utilities.newBlob(decodedBytes, "image/jpeg", fn);
    var file = folder.createFile(blob);

    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (shareErr) {
      // Ignore if workspace domain restrictions prevent public link sharing
    }

    return "https://drive.google.com/file/d/" + file.getId() + "/view?usp=sharing";
  } catch (err) {
    // If any error occurs, do not throw ugly error into sheet, fallback to placeholder
    return "https://drive.google.com/file/d/upload_failed_" + (new Date().getTime());
  }
}

/**
 * SETUP DATABASE OTOMATIS:
 * Membuat semua sheet (Users, MasterTask, TaskLogs, JobBareng, DinasRequests, PeerInspections, WeeklyScores),
 * mewarnai header, membekukan baris atas, dan mengisi data template jika kosong.
 */
function setupDatabase() {
  var ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(SPREADSHEET_ID);
  
  // 1. Setup Sheet: Users (dengan kolom Division & AssignedArea serta Password untuk manajemen langsung)
  var usersHeader = ["ID", "Username", "Password", "Name", "Role", "Unit", "Status", "Phone", "Division", "AssignedArea"];
  var initialUsers = [
    ["u-admin-1", "admin", "admin", "Alpian (Admin FM)", "admin", "Pusat", "Aktif", "08123456789", "OB", "Semua Unit"],
    ["u-kord-01", "lili", "lili123", "Lili Ariyanto (Kord OB)", "kordinator", "Ar Razi", "Aktif", "081298765432", "OB", "Semua Unit OB"],
    ["u-kord-plh", "rahmat", "rahmat123", "Rahmat Hidayat (Kord PLH)", "kordinator", "Semua Unit", "Aktif", "08129999001", "PLH", "Area Pos 1"],
    // Akun Resmi Kepala Unit OB (Monitoring & Penilaian Khusus Per-Unit)
    ["u-ku-tk", "kepala.tk", "password123", "Kepala Unit TK", "kepala_unit", "TK", "Aktif", "08123456701", "OB", "TK"],
    ["u-ku-sd", "kepala.sd", "password123", "Kepala Unit SD", "kepala_unit", "SD", "Aktif", "08123456702", "OB", "SD"],
    ["u-ku-smp", "kepala.smp", "password123", "Kepala Unit SMP", "kepala_unit", "SMP", "Aktif", "08123456703", "OB", "SMP"],
    ["u-ku-pelangi", "kepala.pelangi", "password123", "Kepala Unit Pelangi", "kepala_unit", "Pelangi Direktorat", "Aktif", "08123456704", "OB", "Pelangi Direktorat"],
    ["u-ku-arazi", "kepala.arazi", "password123", "Kepala Unit Ar Razi", "kepala_unit", "Ar Razi", "Aktif", "08123456705", "OB", "Ar Razi"],
    ["u-ku-khaldun", "kepala.khaldun", "password123", "Kepala Unit Khaldun", "kepala_unit", "Khaldun", "Aktif", "08123456706", "OB", "Khaldun"],
    // Staf Lapangan Divisi PLH Resmi
    ["u-plh-pos1", "petugas_pos1", "password123", "Petugas Pos 1 (PLH)", "user", "Pos 1", "Aktif", "081234560005", "PLH", "Area Pos 1"],
    ["u-plh-01", "syahril", "password123", "Ahmad Syahril (PLH)", "user", "Pos 2", "Aktif", "081234560001", "PLH", "Area Pos 2"],
    ["u-plh-02", "andi", "password123", "Andi Komala (PLH)", "user", "Area Khaldun", "Aktif", "081234560002", "PLH", "Area Khaldun"],
    ["u-plh-03", "dedi", "password123", "Dedi Junaedi (PLH)", "user", "Area Ex Minifarm", "Aktif", "081234560003", "PLH", "Area Ex Minifarm"],
    ["u-plh-04", "radilah", "password123", "Radilah (PLH)", "user", "Area Kolam Renang", "Aktif", "081234560004", "PLH", "Area Kolam Renang"]
  ];
  createOrSetupSheet(ss, "Users", usersHeader, initialUsers, "#0f172a");

  // 2. Setup Sheet: MasterTask (Standar Kebersihan Khusus Divisi OB)
  var masterTaskHeader = ["ID", "Title", "Unit", "Category", "TimingType", "Instructions", "PhotoRequired", "IsActive", "Area", "Assignee", "StandardPhotoURL", "Division"];
  var initialOBMasterTasks = [
    ["mt-001", "Pre-Readiness: Pembersihan & Sanitasi Toilet", "Semua Unit", "Harian", "pre_readiness", "Kuras & bersihkan kloset | Isi sabun cuci tangan & tisu | Pel lantai disinfektan", "YA", "AKTIF", "Toilet & Selasar", "Petugas Unit TK (OB)", "", "OB"],
    ["mt-002", "Pre-Readiness: Sapu, Pel & Kerapihan Ruang Kelas", "Semua Unit", "Harian", "pre_readiness", "Sapu bersih debu & sampah kolong meja | Pel lantai wangi | Rapikan formasi meja-kursi", "YA", "AKTIF", "Ruang Kelas", "Semua Petugas", "", "OB"],
    ["mt-003", "Pre-Readiness: Penyemprotan Disinfektan Handle Pintu & Meja Guru", "Semua Unit", "Harian", "pre_readiness", "Lap handle pintu & saklar | Bersihkan meja & kursi guru", "YA", "AKTIF", "Area Umum & Guru", "Petugas Unit SD (OB)", "", "OB"],
    ["mt-004", "Pre-Readiness: Pengosongan Seluruh Tempat Sampah", "Semua Unit", "Harian", "pre_readiness", "Angkut seluruh tempat sampah kelas & selasar ke TPS | Pasang trashbag baru", "YA", "AKTIF", "Selasar & Koridor", "Semua Petugas", "", "OB"],
    ["mt-005", "Pembersihan Rutin Selasar, Koridor & Tangga", "Semua Unit", "Harian", "anytime", "Sapu selasar | Pel jika ada noda atau licin | Cek kebersihan handrail tangga", "YA", "AKTIF", "Koridor & Tangga", "Semua Petugas", "", "OB"],
    ["mt-006", "Pengecekan Dispenser & Air Minum Galon", "Semua Unit", "Harian", "anytime", "Cek ketersediaan air galon siswa & guru | Lap baki tetesan dispenser", "TIDAK", "AKTIF", "Pantry & Koridor", "Semua Petugas", "", "OB"],
    ["mt-007", "Clock Out: Penguncian Pintu, Jendela & Matikan AC/Lampu", "Semua Unit", "Harian", "clock_out", "Pastikan seluruh AC & lampu mati | Kunci jendela & pintu ruangan", "YA", "AKTIF", "Seluruh Ruangan Unit", "Petugas Pelangi (OB)", "", "OB"],
    ["mt-008", "Clock Out: Pembersihan Akhir Toilet & Wastafel", "Semua Unit", "Harian", "clock_out", "Keringkan lantai | Matikan keran air | Pastikan tidak ada air terbuang", "YA", "AKTIF", "Toilet Unit", "Semua Petugas", "", "OB"],
    ["mt-009", "Clock Out: Pengangkutan Sampah Sore ke TPS Akhir", "Semua Unit", "Harian", "clock_out", "Pastikan tidak ada sisa sampah organik di dalam gedung", "YA", "AKTIF", "TPS Luar", "Semua Petugas", "", "OB"],
    ["mt-012", "Pembersihan Kaca Jendela Luar & Dalam", "Semua Unit", "Mingguan", "anytime", "Gunakan wiper & pembersih kaca | Lap bingkai kusen", "YA", "AKTIF", "Jendela Gedung", "Semua Petugas", "", "OB"],
    ["mt-013", "Deep Cleaning Saluran Air & Drainase Selokan", "Semua Unit", "Mingguan", "anytime", "Angkat endapan lumpur | Pastikan aliran air lancar bebas jentik", "YA", "AKTIF", "Saluran Selokan", "Semua Petugas", "", "OB"],
    ["mt-014", "Pembersihan Sawang Langit-langit & Plafon Tinggi", "Semua Unit", "Bulanan", "anytime", "Gunakan stik panjang sawang | Bersihkan exhaust fan", "YA", "AKTIF", "Plafon & Exhaust", "Semua Petugas", "", "OB"]
  ];
  createOrSetupSheet(ss, "MasterTask", masterTaskHeader, initialOBMasterTasks, "#1e3a8a");

  // 3. Setup Sheet: MasterTask_PLH (Standar Pemeliharaan Khusus Divisi PLH per 5 Wilayah Resmi)
  var initialPLHMasterTasks = [
    ["mt-plh-01", "Pre-Readiness: Penyiraman Taman & Perapihan Area Pos 1", "Semua Unit", "Harian", "pre_readiness", "Siram tanaman hias & rumput gerbang utama | Sapu daun gugur paving drop-off | Rapikan selang", "YA", "AKTIF", "Area Pos 1", "Rahmat Hidayat (Kord PLH)", "", "PLH"],
    ["mt-plh-02", "Pre-Readiness: Kebersihan Taman & Drainase Area Pos 2", "Semua Unit", "Harian", "pre_readiness", "Sapu serasah daun kering sekeliling Pos 2 | Cek grill saluran pembuangan air | Siram tanaman pot", "YA", "AKTIF", "Area Pos 2", "Ahmad Syahril (PLH)", "", "PLH"],
    ["mt-plh-03", "Perawatan Lanskap Terbuka, Taman & Jalur Pedestrian Khaldun", "Semua Unit", "Harian", "anytime", "Siram tanaman lanskap terbuka | Bersihkan jalur pedestrian dari lumut/daun | Cek kesehatan pohon", "YA", "AKTIF", "Area Khaldun", "Andi Komala (PLH)", "", "PLH"],
    ["mt-plh-04", "Pemeliharaan Bedengan Pembibitan, Kompos & Gulma Ex Minifarm", "Semua Unit", "Harian", "anytime", "Kelola bak komposter organik daun | Rapikan bedengan tanaman produktif | Cabut rumput liar", "YA", "AKTIF", "Area Ex Minifarm", "Dedi Junaedi (PLH)", "", "PLH"],
    ["mt-plh-05", "Pembersihan Daun, Bibir Kolam & Saluran Area Kolam Renang", "Semua Unit", "Harian", "anytime", "Jaring serasah di permukaan kolam | Sikat deck pinggir kolam | Cek sirkulasi pompa filter air", "YA", "AKTIF", "Area Kolam Renang", "Radilah (PLH)", "", "PLH"],
    ["mt-plh-06", "Clock Out: Perapihan Selang Air, Mesin Rumput & Kerapihan Area", "Semua Unit", "Harian", "clock_out", "Bersihkan & keringkan gunting dahan/cangkul | Gulung selang air rapi | Kunci gudang alat", "YA", "AKTIF", "Area Pos 1", "Semua Petugas (PLH)", "", "PLH"]
  ];
  createOrSetupSheet(ss, "MasterTask_PLH", masterTaskHeader, initialPLHMasterTasks, "#065f46");

  // 4. Setup Sheet: TaskLogs (Log Harian Divisi OB)
  var taskLogsHeader = [
    "ID", "Timestamp", "Date", "UserID", "UserName", "Unit", 
    "TaskTitle", "Category", "TimingType", "Status", "IsLate", 
    "LateReason", "LateReportStatus", "PhotoURL", "Notes", "KordinatorScore", "KordinatorNotes", 
    "PeerInspector", "PeerStatus", "PeerNotes", "Division"
  ];
  createOrSetupSheet(ss, "TaskLogs", taskLogsHeader, [], "#1e293b");

  // 5. Setup Sheet: TaskLogs_PLH (Log Harian Divisi PLH)
  createOrSetupSheet(ss, "TaskLogs_PLH", taskLogsHeader, [], "#047857");

  // 6. Setup Sheet: JobBareng (Tugas Bersama / Insidental OB)
  var jobBarengHeader = ["ID", "Title", "Description", "Date", "TargetUnit", "TargetArea", "Status", "Participants", "CompletedUsers", "CreatedAt", "AssignmentType", "AssignedUsers", "Division"];
  var initialOBJobBareng = [];
  createOrSetupSheet(ss, "JobBareng", jobBarengHeader, initialOBJobBareng, "#3730a3");

  // 7. Setup Sheet: JobBareng_PLH (Kerja Bakti & Tanggap Insidental PLH: Pohon / Taman)
  var initialPLHJobBareng = [];
  createOrSetupSheet(ss, "JobBareng_PLH", jobBarengHeader, initialPLHJobBareng, "#15803d");

  // 8. Setup Sheet: WeeklyScores (Nilai Mingguan OB - Mendukung Akumulasi Nilai Kordinator & Kepala Unit)
  var weeklyHeader = [
    "ID", "UserID", "UserName", "Unit", "SaturdayDate", "Year", "DateRange", 
    "Score", "KordinatorName", "CategoryScoresJSON", "Notes", "Timestamp",
    "EvaluatorRole", "KordinatorScore", "KepalaUnitScore", "KepalaUnitName", "KepalaUnitNotes", "AccumulatedScore"
  ];
  createOrSetupSheet(ss, "WeeklyScores", weeklyHeader, [], "#334155");

  // 9. Setup Sheet: WeeklyScores_PLH (Nilai Mingguan Staf PLH per Area)
  createOrSetupSheet(ss, "WeeklyScores_PLH", weeklyHeader, [], "#166534");

  // 10. Setup Sheet: WorkOrder_Pohon (Inventaris Pohon & Laporan Cek Harian per 5 Wilayah)
  var treeWorkOrdersHeader = [
    "ID", "Date", "Area", "TreeName", "Condition", "TreatmentNeeded",
    "HandlerType", "VendorName", "VendorCost", "ScheduledWeek", "Urgency",
    "Status", "Notes", "PhotoBeforeURL", "PhotoAfterURL", "ReportedBy", "ReportedByName",
    "LastCheckedDate", "LastCheckedTime", "LastCheckedByName", "CheckStatusToday", "InspectionNotes",
    "CompletedAt", "CompletedByName", "CreatedAt",
    "TreatmentStatus", "HandledByName", "HandledAt", "TreatmentReport",
    "DrivePhotoBeforeURL", "DrivePhotoAfterURL", "InspectionHistoryJSON",
    "StandardPhotoURL", "StandardPhotoAngleGuide", "StandardInstructions"
  ];
  var initialTreeOrders = [
    // 1. Area Kolam Renang (Radilah)
    ["two-2026-001", "", "Area Kolam Renang", "Pohon Trembesi Rimbun Dekat Kolam Renang", "Normal / Sehat", "Penjarangan Kanopi Rimbun", "Internal PLH", "", 0, "", "Rendah", "Selesai", "", "", "", "u-plh-04", "Radilah (PLH)", "", "", "Radilah (PLH)", "Belum Dicek", "", "", "", new Date().toISOString(), "Tidak Perlu Penanganan", "", "", "", "", "", "[]", "", "", ""],
    ["two-2026-014", "", "Area Kolam Renang", "Pohon Kelapa Gading Sisi Kolam Renang", "Normal / Sehat", "Pemangkasan Ringan (Pruning Dahan Bawah)", "Internal PLH", "", 0, "", "Rendah", "Selesai", "", "", "", "u-plh-04", "Radilah (PLH)", "", "", "Radilah (PLH)", "Belum Dicek", "", "", "", new Date().toISOString(), "Tidak Perlu Penanganan", "", "", "", "", "", "[]", "", "", ""],
    ["two-2026-015", "", "Area Kolam Renang", "Pohon Beringin Dolar Taman Kolam", "Normal / Sehat", "Pemangkasan Ringan (Pruning Dahan Bawah)", "Internal PLH", "", 0, "", "Rendah", "Selesai", "", "", "", "u-plh-04", "Radilah (PLH)", "", "", "Radilah (PLH)", "Belum Dicek", "", "", "", new Date().toISOString(), "Tidak Perlu Penanganan", "", "", "", "", "", "[]", "", "", ""],

    // 2. Area Pos 1 (Petugas Pos 1)
    ["two-2026-004", "", "Area Pos 1", "Pohon Beringin & Mahoni Pintu Masuk Gerbang Pos 1", "Normal / Sehat", "Penjarangan Kanopi Rimbun", "Internal PLH", "", 0, "", "Rendah", "Selesai", "", "", "", "u-plh-pos1", "Petugas Pos 1 (PLH)", "", "", "Petugas Pos 1 (PLH)", "Belum Dicek", "", "", "", new Date().toISOString(), "Tidak Perlu Penanganan", "", "", "", "", "", "[]", "", "", ""],
    ["two-2026-006", "", "Area Pos 1", "Pohon Mangga Arumanis Depan Pos 1", "Normal / Sehat", "Pemangkasan Ringan (Pruning Dahan Bawah)", "Internal PLH", "", 0, "", "Rendah", "Selesai", "", "", "", "u-plh-pos1", "Petugas Pos 1 (PLH)", "", "", "Petugas Pos 1 (PLH)", "Belum Dicek", "", "", "", new Date().toISOString(), "Tidak Perlu Penanganan", "", "", "", "", "", "[]", "", "", ""],
    ["two-2026-007", "", "Area Pos 1", "Pohon Pucuk Merah Pagar Depan Pos 1", "Normal / Sehat", "Pemangkasan Ringan (Pruning Dahan Bawah)", "Internal PLH", "", 0, "", "Rendah", "Selesai", "", "", "", "u-plh-pos1", "Petugas Pos 1 (PLH)", "", "", "Petugas Pos 1 (PLH)", "Belum Dicek", "", "", "", new Date().toISOString(), "Tidak Perlu Penanganan", "", "", "", "", "", "[]", "", "", ""],

    // 3. Area Pos 2 (Ahmad Syahril)
    ["two-2026-002", "", "Area Pos 2", "Pohon Ketapang Kencana Dekat Gerbang Pos 2", "Normal / Sehat", "Penjarangan Kanopi Rimbun", "Internal PLH", "", 0, "", "Rendah", "Selesai", "", "", "", "u-plh-01", "Ahmad Syahril (PLH)", "", "", "Ahmad Syahril (PLH)", "Belum Dicek", "", "", "", new Date().toISOString(), "Tidak Perlu Penanganan", "", "", "", "", "", "[]", "", "", ""],
    ["two-2026-008", "", "Area Pos 2", "Pohon Mahoni Samping Pos 2", "Normal / Sehat", "Pemangkasan Ringan (Pruning Dahan Bawah)", "Internal PLH", "", 0, "", "Rendah", "Selesai", "", "", "", "u-plh-01", "Ahmad Syahril (PLH)", "", "", "Ahmad Syahril (PLH)", "Belum Dicek", "", "", "", new Date().toISOString(), "Tidak Perlu Penanganan", "", "", "", "", "", "[]", "", "", ""],
    ["two-2026-009", "", "Area Pos 2", "Pohon Palem Kenari Jalur Gerbang 2", "Normal / Sehat", "Pemangkasan Ringan (Pruning Dahan Bawah)", "Internal PLH", "", 0, "", "Rendah", "Selesai", "", "", "", "u-plh-01", "Ahmad Syahril (PLH)", "", "", "Ahmad Syahril (PLH)", "Belum Dicek", "", "", "", new Date().toISOString(), "Tidak Perlu Penanganan", "", "", "", "", "", "[]", "", "", ""],

    // 4. Area Khaldun (Andi Komala)
    ["two-2026-003", "", "Area Khaldun", "Pohon Flamboyan Area Lanskap Khaldun", "Normal / Sehat", "Pemangkasan Ringan (Pruning Dahan Bawah)", "Internal PLH", "", 0, "", "Rendah", "Selesai", "", "", "", "u-plh-02", "Andi Komala (PLH)", "", "", "Andi Komala (PLH)", "Belum Dicek", "", "", "", new Date().toISOString(), "Tidak Perlu Penanganan", "", "", "", "", "", "[]", "", "", ""],
    ["two-2026-010", "", "Area Khaldun", "Pohon Angsana Belakang Gedung Khaldun", "Normal / Sehat", "Pemangkasan Ringan (Pruning Dahan Bawah)", "Internal PLH", "", 0, "", "Rendah", "Selesai", "", "", "", "u-plh-02", "Andi Komala (PLH)", "", "", "Andi Komala (PLH)", "Belum Dicek", "", "", "", new Date().toISOString(), "Tidak Perlu Penanganan", "", "", "", "", "", "[]", "", "", ""],
    ["two-2026-011", "", "Area Khaldun", "Pohon Tabebuya Kuning Koridor Khaldun", "Normal / Sehat", "Pemangkasan Ringan (Pruning Dahan Bawah)", "Internal PLH", "", 0, "", "Rendah", "Selesai", "", "", "", "u-plh-02", "Andi Komala (PLH)", "", "", "Andi Komala (PLH)", "Belum Dicek", "", "", "", new Date().toISOString(), "Tidak Perlu Penanganan", "", "", "", "", "", "[]", "", "", ""],

    // 5. Area Ex Minifarm (Dedi Junaedi)
    ["two-2026-005", "", "Area Ex Minifarm", "Pohon Mangga & Sengon Samping Bedengan Pembibitan", "Normal / Sehat", "Penjarangan Kanopi Rimbun", "Internal PLH", "", 0, "", "Rendah", "Selesai", "", "", "", "u-plh-03", "Dedi Junaedi (PLH)", "", "", "Dedi Junaedi (PLH)", "Belum Dicek", "", "", "", new Date().toISOString(), "Tidak Perlu Penanganan", "", "", "", "", "", "[]", "", "", ""],
    ["two-2026-012", "", "Area Ex Minifarm", "Pohon Jambu Air Citra Minifarm", "Normal / Sehat", "Pemangkasan Ringan (Pruning Dahan Bawah)", "Internal PLH", "", 0, "", "Rendah", "Selesai", "", "", "", "u-plh-03", "Dedi Junaedi (PLH)", "", "", "Dedi Junaedi (PLH)", "Belum Dicek", "", "", "", new Date().toISOString(), "Tidak Perlu Penanganan", "", "", "", "", "", "[]", "", "", ""],
    ["two-2026-013", "", "Area Ex Minifarm", "Pohon Nangka Mini Area Ex Minifarm", "Normal / Sehat", "Pemangkasan Ringan (Pruning Dahan Bawah)", "Internal PLH", "", 0, "", "Rendah", "Selesai", "", "", "", "u-plh-03", "Dedi Junaedi (PLH)", "", "", "Dedi Junaedi (PLH)", "Belum Dicek", "", "", "", new Date().toISOString(), "Tidak Perlu Penanganan", "", "", "", "", "", "[]", "", "", ""]
  ];
  createOrSetupSheet(ss, "WorkOrder_Pohon", treeWorkOrdersHeader, initialTreeOrders, "#14532d");

  // 11. Setup Sheet: DinasRequests
  var dinasHeader = ["ID", "Date", "UserID", "UserName", "Unit", "Reason", "Destination", "Status", "ApprovedBy", "ApprovedAt", "CreatedAt"];
  createOrSetupSheet(ss, "DinasRequests", dinasHeader, [], "#92400e");

  // 12. Setup Sheet: PeerInspections
  var peerHeader = ["ID", "Date", "InspectorID", "InspectorName", "InspectorUnit", "InspectedUserID", "InspectedUserName", "InspectedUnit", "Area", "Status", "Notes", "PhotoURL", "ChecklistJSON", "Timestamp"];
  createOrSetupSheet(ss, "PeerInspections", peerHeader, [], "#831843");

  // 13. Setup Sheet: TaskLogs_Pohon (Log Riwayat Pengecekan & Penanganan Pohon PLH Terpisah)
  var treeLogsHeader = [
    "LogID", "TreeID", "TreeName", "Area", "Date", "Time",
    "InspectorID", "InspectorName", "Condition", "CheckStatus",
    "TreatmentStatus", "TreatmentNeeded", "HandledByName", "HandledAt",
    "TreatmentReport", "Notes", "PhotoBeforeURL", "PhotoAfterURL",
    "DrivePhotoBeforeURL", "DrivePhotoAfterURL", "Timestamp"
  ];
  var initialTreeLogs = [];
  createOrSetupSheet(ss, "TaskLogs_Pohon", treeLogsHeader, initialTreeLogs, "#15803d");

  // 14. Setup Sheet: PekerjaanTambahan_PLH (Pekerjaan Tambahan / Inisiatif Mandiri Khusus PLH)
  var adhocHeader = [
    "ID", "Date", "UserID", "UserName", "Division", "Area",
    "Title", "Notes", "EstimatedMinutes", "PhotoURL", "Status", "CompletedAt", "CreatedAt"
  ];
  createOrSetupSheet(ss, "PekerjaanTambahan_PLH", adhocHeader, [], "#059669");

  return { success: true, message: "Database Lazuardi FM (Sheet Khusus OB & PLH Terpisah + WorkOrder_Pohon, TaskLogs_Pohon & PekerjaanTambahan_PLH) berhasil disetup otomatis!" };
}

// Helper: Buat sheet dengan format profesional jika belum ada
function createOrSetupSheet(ss, sheetName, headers, seedRows, headerColor) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }

  // Jika sheet kosong, isi header dan seed data
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    if (seedRows && seedRows.length > 0) {
      var safeRows = seedRows.map(function(r) {
        var rowCopy = r.slice(0);
        while (rowCopy.length < headers.length) {
          rowCopy.push("");
        }
        return rowCopy;
      });
      sheet.getRange(2, 1, safeRows.length, headers.length).setValues(safeRows);
    }
  }

  // Format header row
  var headerRange = sheet.getRange(1, 1, 1, headers.length);
  headerRange.setBackground(headerColor || "#0f172a");
  headerRange.setFontColor("#FFFFFF");
  headerRange.setFontWeight("bold");
  headerRange.setHorizontalAlignment("center");
  sheet.setFrozenRows(1);
  
  // Auto-resize columns
  for (var c = 1; c <= headers.length; c++) {
    sheet.autoResizeColumn(c);
  }
}

/**
 * Web App GET Endpoint:
 * Mengambil data database secara cepat & ringan dari Sheet OB & PLH terpisah.
 */
function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) ? e.parameter.action : "getAll";
    var ss = SpreadsheetApp.openById(SPREADSHEET_ID);

    if (action === "setup") {
      var setupRes = setupDatabase();
      return jsonOutput(setupRes);
    }

    if (action === "ping") {
      return jsonOutput({ success: true, message: "Lazuardi FM Apps Script Connected!" });
    }

    var limit = (e && e.parameter && e.parameter.limit) ? parseInt(e.parameter.limit, 10) : 1500;
    var fetchAll = (e && e.parameter && (e.parameter.all === "true" || e.parameter.action === "getAllFull"));

    var result = {
      users: readSheet(ss, "Users", 0, true),
      masterTasks: readSheet(ss, "MasterTask", 0, true),
      masterTasks_plh: readSheet(ss, "MasterTask_PLH", 0, true),
      taskLogs: readSheet(ss, "TaskLogs", limit, fetchAll),
      taskLogs_plh: readSheet(ss, "TaskLogs_PLH", limit, fetchAll),
      jobBareng: readSheet(ss, "JobBareng", 0, true),
      jobBareng_plh: readSheet(ss, "JobBareng_PLH", 0, true),
      weeklyScores: readSheet(ss, "WeeklyScores", 500, fetchAll),
      weeklyScores_plh: readSheet(ss, "WeeklyScores_PLH", 500, fetchAll),
      workOrderPohon: readSheet(ss, "WorkOrder_Pohon", 0, true),
      taskLogs_pohon: readSheet(ss, "TaskLogs_Pohon", 0, true),
      adhocTasks_plh: readSheet(ss, "PekerjaanTambahan_PLH", 0, true),
      dinasRequests: readSheet(ss, "DinasRequests", 0, true),
      peerInspections: readSheet(ss, "PeerInspections", 500, fetchAll),
      timestamp: new Date().toISOString()
    };

    return jsonOutput({ success: true, data: result });
  } catch (err) {
    return jsonOutput({ success: false, error: String(err) });
  }
}

/**
 * Web App POST Endpoint:
 * Menerima real-time log task baru (diarahkan ke TaskLogs atau TaskLogs_PLH sesuai divisi).
 */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(8000);
  } catch (lockErr) {
    // If lock fails, still attempt to proceed
  }

  try {
    var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    var rawContents = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    var payload = JSON.parse(rawContents);

    // 0. Targeted sheet updates
    if (payload.action === "saveUsers" && payload.users) {
      writeSheet(ss, "Users", payload.users);
      return jsonOutput({ success: true, message: "Data Users berhasil diperbarui!" });
    }
    if (payload.action === "saveMasterTasks" && payload.masterTasks) {
      writeSheet(ss, "MasterTask", payload.masterTasks);
      return jsonOutput({ success: true, message: "MasterTask (OB) berhasil diperbarui!" });
    }
    if (payload.action === "saveMasterTasks_PLH" && payload.masterTasks_plh) {
      writeSheet(ss, "MasterTask_PLH", payload.masterTasks_plh);
      return jsonOutput({ success: true, message: "MasterTask_PLH berhasil diperbarui!" });
    }
    if (payload.action === "saveJobBareng" && payload.jobBareng) {
      writeSheet(ss, "JobBareng", payload.jobBareng);
      return jsonOutput({ success: true, message: "JobBareng (OB) berhasil diperbarui!" });
    }
    if (payload.action === "saveJobBareng_PLH" && payload.jobBareng_plh) {
      writeSheet(ss, "JobBareng_PLH", payload.jobBareng_plh);
      return jsonOutput({ success: true, message: "JobBareng_PLH berhasil diperbarui!" });
    }
    if (payload.action === "saveWeeklyScores" && payload.weeklyScores) {
      writeSheet(ss, "WeeklyScores", payload.weeklyScores);
      return jsonOutput({ success: true, message: "WeeklyScores (OB) berhasil diperbarui!" });
    }
    if (payload.action === "saveWeeklyScores_PLH" && payload.weeklyScores_plh) {
      writeSheet(ss, "WeeklyScores_PLH", payload.weeklyScores_plh);
      return jsonOutput({ success: true, message: "WeeklyScores_PLH berhasil diperbarui!" });
    }
    if (payload.action === "saveWorkOrders" || payload.action === "saveWorkOrderPohon") {
      if (payload.workOrders) writeSheet(ss, "WorkOrder_Pohon", payload.workOrders);
      if (payload.workOrderPohon) writeSheet(ss, "WorkOrder_Pohon", payload.workOrderPohon);
      if (payload.taskLogsPohon) writeSheet(ss, "TaskLogs_Pohon", payload.taskLogsPohon);
      return jsonOutput({ success: true, message: "WorkOrder_Pohon & TaskLogs_Pohon berhasil diperbarui!" });
    }
    if (payload.action === "saveDinas" && payload.dinasRequests) {
      writeSheet(ss, "DinasRequests", payload.dinasRequests);
      return jsonOutput({ success: true, message: "DinasRequests berhasil diperbarui!" });
    }
    if (payload.action === "saveAdhocTasks" && payload.adhocTasks) {
      writeSheet(ss, "PekerjaanTambahan_PLH", payload.adhocTasks);
      return jsonOutput({ success: true, message: "PekerjaanTambahan_PLH berhasil diperbarui!" });
    }

    // 1. Single Task Log Real-time Append / Upsert (Rute otomatis ke TaskLogs_PLH vs TaskLogs)
    if (payload.action === "logTask" && payload.logRow) {
      var isPlh = false;
      if (payload.division === "PLH" || payload.division === "plh") {
        isPlh = true;
      } else if (payload.logRow.length > 20 && String(payload.logRow[20] || "").toUpperCase() === "PLH") {
        isPlh = true;
      } else if (String(payload.logRow[4] || "").indexOf("(PLH)") > -1 || String(payload.logRow[3] || "").indexOf("plh") > -1) {
        isPlh = true;
      }

      var targetSheetName = isPlh ? "TaskLogs_PLH" : "TaskLogs";
      var sheet = ss.getSheetByName(targetSheetName);
      if (!sheet) {
        setupDatabase();
        sheet = ss.getSheetByName(targetSheetName);
      }

      // Check PhotoURL
      var photoIdx = payload.logRow.length >= 20 ? 13 : 12;
      if (payload.logRow[photoIdx] && typeof payload.logRow[photoIdx] === "string" && (payload.logRow[photoIdx].indexOf("data:image") === 0 || payload.logRow[photoIdx].length > 500)) {
        var staffName = (payload.logRow[4] || "staff").toString().replace(/\s+/g, "_");
        var fn = "bukti_" + (isPlh ? "PLH_" : "OB_") + staffName + "_" + (new Date().getTime()) + ".jpg";
        payload.logRow[photoIdx] = saveBase64ImageToDrive(payload.logRow[photoIdx], fn);
      }

      var lastRow = sheet.getLastRow();
      var existingRowIndex = -1;

      if (lastRow > 1) {
        var scanCount = Math.min(100, lastRow - 1);
        var scanStart = Math.max(2, lastRow - scanCount + 1);
        var data = sheet.getRange(scanStart, 1, scanCount, Math.min(sheet.getLastColumn(), 10)).getValues();
        var targetId = String(payload.logRow[0] || "");
        var targetUserId = String(payload.logRow[3] || "");
        var targetDate = String(payload.logRow[2] || "");
        var targetTitle = String(payload.logRow[6] || "").toLowerCase().trim();

        for (var r = data.length - 1; r >= 0; r--) {
          var rowId = String(data[r][0] || "");
          var rowDate = String(data[r][2] || "");
          var rowUserId = String(data[r][3] || "");
          var rowTitle = String(data[r][6] || "").toLowerCase().trim();

          if (rowId === targetId || (rowUserId === targetUserId && rowDate === targetDate && rowTitle === targetTitle)) {
            existingRowIndex = scanStart + r;
            break;
          }
        }
      }

      if (existingRowIndex > 1) {
        sheet.getRange(existingRowIndex, 1, 1, payload.logRow.length).setValues([payload.logRow]);
      } else {
        sheet.appendRow(payload.logRow);
      }

      return jsonOutput({ 
        success: true, 
        message: "Log tersimpan di sheet " + targetSheetName + "!", 
        sheetTarget: targetSheetName,
        photoUrl: payload.logRow[photoIdx] 
      });
    }

    // 2. Single Peer Inspection Real-time
    if (payload.action === "logPeerInspection" && payload.inspectionRow) {
      var pSheet = ss.getSheetByName("PeerInspections");
      if (!pSheet) {
        setupDatabase();
        pSheet = ss.getSheetByName("PeerInspections");
      }

      var photoColIdx = 11;
      if (payload.inspectionRow[photoColIdx] && typeof payload.inspectionRow[photoColIdx] === "string" && (payload.inspectionRow[photoColIdx].indexOf("data:image") === 0 || payload.inspectionRow[photoColIdx].length > 500)) {
        var inspectorName = (payload.inspectionRow[3] || "inspector").toString().replace(/\s+/g, "_");
        var pfn = "inspeksi_" + inspectorName + "_" + (new Date().getTime()) + ".jpg";
        payload.inspectionRow[photoColIdx] = saveBase64ImageToDrive(payload.inspectionRow[photoColIdx], pfn);
      }

      var pLastRow = pSheet.getLastRow();
      var existingPeerIndex = -1;

      if (pLastRow > 1) {
        var pScanCount = Math.min(60, pLastRow - 1);
        var pScanStart = Math.max(2, pLastRow - pScanCount + 1);
        var pData = pSheet.getRange(pScanStart, 1, pScanCount, Math.min(pSheet.getLastColumn(), 8)).getValues();
        var pTargetId = String(payload.inspectionRow[0] || "");
        var pTargetInspectorId = String(payload.inspectionRow[2] || "");
        var pTargetDate = String(payload.inspectionRow[1] || "");
        var pTargetTargetUserId = String(payload.inspectionRow[5] || "");

        for (var pr = pData.length - 1; pr >= 0; pr--) {
          var prId = String(pData[pr][0] || "");
          var prDate = String(pData[pr][1] || "");
          var prInspectorId = String(pData[pr][2] || "");
          var prTargetUserId = String(pData[pr][5] || "");

          if (prId === pTargetId || (prInspectorId === pTargetInspectorId && prDate === pTargetDate && prTargetUserId === pTargetTargetUserId)) {
            existingPeerIndex = pScanStart + pr;
            break;
          }
        }
      }

      if (existingPeerIndex > 1) {
        pSheet.getRange(existingPeerIndex, 1, 1, payload.inspectionRow.length).setValues([payload.inspectionRow]);
      } else {
        pSheet.appendRow(payload.inspectionRow);
      }

      return jsonOutput({ 
        success: true, 
        message: "Laporan inspeksi silang tersimpan di Google Sheet!", 
        photoUrl: payload.inspectionRow[photoColIdx] 
      });
    }

    // 3. Upload Photo Proof to Google Drive Folder
    if (payload.action === "uploadPhoto" && payload.base64) {
      var driveUrl = saveBase64ImageToDrive(payload.base64, payload.filename);
      return jsonOutput({
        success: true,
        driveUrl: driveUrl,
        webViewLink: driveUrl
      });
    }

    // 4. Setup Database Trigger
    if (payload.action === "setupDatabase") {
      var setupResult = setupDatabase();
      return jsonOutput(setupResult);
    }

    // 5. Batch Sync Full Data (Mendukung Sheet OB dan Sheet PLH Terpisah)
    if (payload.users && payload.users.length) writeSheet(ss, "Users", payload.users);
    
    // OB Sheets
    if (payload.masterTasks && payload.masterTasks.length) writeSheet(ss, "MasterTask", payload.masterTasks);
    if (payload.taskLogs && payload.taskLogs.length) writeSheet(ss, "TaskLogs", payload.taskLogs);
    if (payload.jobBareng && payload.jobBareng.length) writeSheet(ss, "JobBareng", payload.jobBareng);
    if (payload.weeklyScores && payload.weeklyScores.length) writeSheet(ss, "WeeklyScores", payload.weeklyScores);
    
    // PLH Sheets
    if (payload.masterTasks_plh && payload.masterTasks_plh.length) writeSheet(ss, "MasterTask_PLH", payload.masterTasks_plh);
    if (payload.taskLogs_plh && payload.taskLogs_plh.length) writeSheet(ss, "TaskLogs_PLH", payload.taskLogs_plh);
    if (payload.jobBareng_plh && payload.jobBareng_plh.length) writeSheet(ss, "JobBareng_PLH", payload.jobBareng_plh);
    if (payload.weeklyScores_plh && payload.weeklyScores_plh.length) writeSheet(ss, "WeeklyScores_PLH", payload.weeklyScores_plh);
    if (payload.workOrderPohon && payload.workOrderPohon.length) writeSheet(ss, "WorkOrder_Pohon", payload.workOrderPohon);
    if (payload.taskLogsPohon && payload.taskLogsPohon.length) writeSheet(ss, "TaskLogs_Pohon", payload.taskLogsPohon);
    if (payload.adhocTasks && payload.adhocTasks.length) writeSheet(ss, "PekerjaanTambahan_PLH", payload.adhocTasks);

    if (payload.dinasRequests && payload.dinasRequests.length) writeSheet(ss, "DinasRequests", payload.dinasRequests);
    if (payload.peerInspections && payload.peerInspections.length) writeSheet(ss, "PeerInspections", payload.peerInspections);

    return jsonOutput({ 
      success: true, 
      message: "Sinkronisasi 2 arah berhasil diperbarui di Google Sheet (OB & PLH terpisah)!", 
      timestamp: new Date().toISOString() 
    });
  } catch (err) {
    return jsonOutput({ success: false, error: String(err) });
  } finally {
    try {
      lock.releaseLock();
    } catch (eRel) {}
  }
}

// Baca data sheet cepat dengan optimasi limit baris
function readSheet(ss, sheetName, limit, fetchAll) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol < 1) return [];

  var startRow = 2;
  var numRows = lastRow - 1;

  // Jika membaca TaskLogs dalam mode reguler, ambil baris-baris terbaru dengan batas aman (default 1500)
  if ((sheetName === "TaskLogs" || sheetName === "TaskLogs_PLH") && !fetchAll) {
    var readLimit = limit || 1500;
    if (numRows > readLimit) {
      startRow = Math.max(2, lastRow - readLimit + 1);
      numRows = lastRow - startRow + 1;
    }
  } else if (limit && limit > 0 && numRows > limit && !fetchAll) {
    startRow = Math.max(2, lastRow - limit + 1);
    numRows = lastRow - startRow + 1;
  }

  var rows = sheet.getRange(startRow, 1, numRows, lastCol).getValues();
  for (var r = 0; r < rows.length; r++) {
    var row = rows[r];
    if (row[1] instanceof Date) {
      row[1] = Utilities.formatDate(
        row[1],
        "GMT+7",
        sheetName === "PekerjaanTambahan_PLH" ? "yyyy-MM-dd" : "yyyy-MM-dd HH:mm:ss"
      );
    }
    if (row[2] instanceof Date) {
      row[2] = Utilities.formatDate(row[2], "GMT+7", "yyyy-MM-dd");
    }
  }
  return rows;
}

// Tulis data sheet dengan mempertahankan format header dan otomatis konversi foto base64 ke Google Drive
function writeSheet(ss, sheetName, rows) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }
  
  if (rows && rows.length > 0) {
    // 1. TaskLogs & TaskLogs_PLH: Konversi foto base64 ke Drive & Lindungi riwayat agar tidak hilang
    if (sheetName === "TaskLogs" || sheetName === "TaskLogs_PLH") {
      for (var r = 1; r < rows.length; r++) {
        var row = rows[r];
        var photoIdx = row.length >= 20 ? 13 : 12;
        if (row && row[photoIdx] && typeof row[photoIdx] === "string" && (row[photoIdx].indexOf("data:image") === 0 || row[photoIdx].length > 500)) {
          var staff = (row[4] || "staff").toString().replace(/\s+/g, "_");
          row[photoIdx] = saveBase64ImageToDrive(row[photoIdx], "bukti_" + staff + "_" + r + "_" + (new Date().getTime()) + ".jpg");
        }
      }

      // Concurrency & Persistence Protection:
      // Data riwayat task logs di Google Sheets TIDAK BOLEH hilang otomatis.
      // Selalu gabungkan (merge) dengan baris yang sudah ada berdasarkan ID (col 0).
      var existingData = sheet.getDataRange().getValues();
      if (existingData.length > 1) {
        var existingMap = {};
        for (var ex = 1; ex < existingData.length; ex++) {
          var exRow = existingData[ex];
          var exId = String(exRow[0] || "").trim();
          if (exId && exId !== "ID") existingMap[exId] = exRow;
        }
        for (var inR = 1; inR < rows.length; inR++) {
          var inRow = rows[inR];
          var inId = String(inRow[0] || "").trim();
          if (inId && inId !== "ID") {
            if (existingMap[inId]) {
              var mergedLog = existingMap[inId].slice(0);
              for (var c = 0; c < inRow.length; c++) {
                if (inRow[c] !== "" && inRow[c] !== null && inRow[c] !== undefined) {
                  mergedLog[c] = inRow[c];
                }
              }
              existingMap[inId] = mergedLog;
            } else {
              existingMap[inId] = inRow;
            }
          }
        }
        var mergedRows = [rows[0]];
        for (var key in existingMap) {
          mergedRows.push(existingMap[key]);
        }
        rows = mergedRows;
      }
    } else if (sheetName === "MasterTask" || sheetName === "MasterTask_PLH") {
      // 2. MasterTask & MasterTask_PLH: Konversi foto standar & lindungi daftar SOP
      for (var r = 1; r < rows.length; r++) {
        var row = rows[r];
        if (row && row[10] && typeof row[10] === "string" && (row[10].indexOf("data:image") === 0 || row[10].length > 500)) {
          row[10] = saveBase64ImageToDrive(row[10], "standar_sop_" + r + "_" + (new Date().getTime()) + ".jpg");
        }
      }

      var existingTaskData = sheet.getDataRange().getValues();
      if (existingTaskData.length > 1) {
        var existingTaskMap = {};
        for (var extk = 1; extk < existingTaskData.length; extk++) {
          var extkRow = existingTaskData[extk];
          var extkId = String(extkRow[0] || "").trim();
          if (extkId && extkId !== "ID") existingTaskMap[extkId] = extkRow;
        }
        for (var inTk = 1; inTk < rows.length; inTk++) {
          var inTkRow = rows[inTk];
          var inTkId = String(inTkRow[0] || "").trim();
          if (inTkId && inTkId !== "ID") {
            if (existingTaskMap[inTkId]) {
              var mergedTaskRow = existingTaskMap[inTkId].slice(0);
              for (var tc = 0; tc < inTkRow.length; tc++) {
                if (inTkRow[tc] !== "" && inTkRow[tc] !== null && inTkRow[tc] !== undefined) {
                  mergedTaskRow[tc] = inTkRow[tc];
                }
              }
              existingTaskMap[inTkId] = mergedTaskRow;
            } else {
              existingTaskMap[inTkId] = inTkRow;
            }
          }
        }
        var mergedTaskRows = [rows[0]];
        for (var tkKey in existingTaskMap) {
          mergedTaskRows.push(existingTaskMap[tkKey]);
        }
        rows = mergedTaskRows;
      }
    } else if (sheetName === "JobBareng" || sheetName === "JobBareng_PLH") {
      // 3. JobBareng & JobBareng_PLH
      var existingJobData = sheet.getDataRange().getValues();
      if (existingJobData.length > 1) {
        var existingJobMap = {};
        for (var exj = 1; exj < existingJobData.length; exj++) {
          var exjRow = existingJobData[exj];
          var exjId = String(exjRow[0] || "").trim();
          if (exjId && exjId !== "ID") existingJobMap[exjId] = exjRow;
        }
        for (var inJ = 1; inJ < rows.length; inJ++) {
          var inJRow = rows[inJ];
          var inJId = String(inJRow[0] || "").trim();
          if (inJId && inJId !== "ID") {
            if (existingJobMap[inJId]) {
              var mergedJRow = existingJobMap[inJId].slice(0);
              for (var jc = 0; jc < inJRow.length; jc++) {
                if (inJRow[jc] !== "" && inJRow[jc] !== null && inJRow[jc] !== undefined) {
                  mergedJRow[jc] = inJRow[jc];
                }
              }
              existingJobMap[inJId] = mergedJRow;
            } else {
              existingJobMap[inJId] = inJRow;
            }
          }
        }
        var mergedJobRows = [rows[0]];
        for (var jKey in existingJobMap) {
          mergedJobRows.push(existingJobMap[jKey]);
        }
        rows = mergedJobRows;
      }
    } else if (sheetName === "WeeklyScores" || sheetName === "WeeklyScores_PLH") {
      // 4. WeeklyScores & WeeklyScores_PLH
      var existingWsData = sheet.getDataRange().getValues();
      if (existingWsData.length > 1) {
        var existingWsMap = {};
        for (var exw = 1; exw < existingWsData.length; exw++) {
          var exwRow = existingWsData[exw];
          var exwId = String(exwRow[0] || "").trim();
          if (exwId && exwId !== "ID") existingWsMap[exwId] = exwRow;
        }
        for (var inW = 1; inW < rows.length; inW++) {
          var inWRow = rows[inW];
          var inWId = String(inWRow[0] || "").trim();
          if (inWId && inWId !== "ID") {
            if (existingWsMap[inWId]) {
              var mergedWRow = existingWsMap[inWId].slice(0);
              for (var wc = 0; wc < inWRow.length; wc++) {
                if (inWRow[wc] !== "" && inWRow[wc] !== null && inWRow[wc] !== undefined) {
                  mergedWRow[wc] = inWRow[wc];
                }
              }
              existingWsMap[inWId] = mergedWRow;
            } else {
              existingWsMap[inWId] = inWRow;
            }
          }
        }
        var mergedWsRows = [rows[0]];
        for (var wKey in existingWsMap) {
          mergedWsRows.push(existingWsMap[wKey]);
        }
        rows = mergedWsRows;
      }
    } else if (sheetName === "PeerInspections") {
      for (var r = 1; r < rows.length; r++) {
        var row = rows[r];
        if (row && row[11] && typeof row[11] === "string" && (row[11].indexOf("data:image") === 0 || row[11].length > 500)) {
          var inspector = (row[3] || "inspector").toString().replace(/\s+/g, "_");
          row[11] = saveBase64ImageToDrive(row[11], "inspeksi_" + inspector + "_" + r + "_" + (new Date().getTime()) + ".jpg");
        }
      }
      var existingPiData = sheet.getDataRange().getValues();
      if (existingPiData.length > 1) {
        var existingPiMap = {};
        for (var exp = 1; exp < existingPiData.length; exp++) {
          var expRow = existingPiData[exp];
          var expId = String(expRow[0] || "").trim();
          if (expId && expId !== "ID") existingPiMap[expId] = expRow;
        }
        for (var inP = 1; inP < rows.length; inP++) {
          var inPRow = rows[inP];
          var inPId = String(inPRow[0] || "").trim();
          if (inPId && inPId !== "ID") {
            existingPiMap[inPId] = inPRow;
          }
        }
        var mergedPiRows = [rows[0]];
        for (var pKey in existingPiMap) {
          mergedPiRows.push(existingPiMap[pKey]);
        }
        rows = mergedPiRows;
      }
    } else if (sheetName === "WorkOrder_Pohon") {
      // Concurrency & Persistence Protection:
      // Merge with existing trees by Tree ID (col 0).
      // Data pohon di Google Sheets TIDAK BOLEH hilang otomatis kecuali dihapus manual oleh user di Google Sheets!
      // Incoming fields update existing row without blanking out existing data or history.
      var existingTreeData = sheet.getDataRange().getValues();
      if (existingTreeData.length > 1) {
        var existingTreeMap = {};
        for (var ext = 1; ext < existingTreeData.length; ext++) {
          var extRow = existingTreeData[ext];
          var extId = String(extRow[0] || "").trim();
          if (extId && extId !== "ID") existingTreeMap[extId] = extRow;
        }
        for (var inT = 1; inT < rows.length; inT++) {
          var inTreeRow = rows[inT];
          var inTreeId = String(inTreeRow[0] || "").trim();
          if (inTreeId && inTreeId !== "ID") {
            if (existingTreeMap[inTreeId]) {
              var mergedTreeRow = existingTreeMap[inTreeId].slice(0);
              for (var tc = 0; tc < inTreeRow.length; tc++) {
                if (inTreeRow[tc] !== "" && inTreeRow[tc] !== null && inTreeRow[tc] !== undefined) {
                  mergedTreeRow[tc] = inTreeRow[tc];
                }
              }
              // Smart-merge InspectionHistoryJSON (col 31) so past history is NEVER lost
              try {
                var oldH = JSON.parse(existingTreeMap[inTreeId][31] || "[]");
                var newH = JSON.parse(inTreeRow[31] || "[]");
                var hMap = {};
                for (var oIdx = 0; oIdx < oldH.length; oIdx++) {
                  if (oldH[oIdx] && oldH[oIdx].id) hMap[oldH[oIdx].id] = oldH[oIdx];
                }
                for (var nIdx = 0; nIdx < newH.length; nIdx++) {
                  if (newH[nIdx] && newH[nIdx].id) hMap[newH[nIdx].id] = newH[nIdx];
                }
                var combinedH = [];
                for (var hKey in hMap) combinedH.push(hMap[hKey]);
                mergedTreeRow[31] = JSON.stringify(combinedH);
              } catch (eH) {}
              existingTreeMap[inTreeId] = mergedTreeRow;
            } else {
              existingTreeMap[inTreeId] = inTreeRow;
            }
          }
        }
        var mergedTreeRows = [rows[0]];
        for (var tKey in existingTreeMap) {
          mergedTreeRows.push(existingTreeMap[tKey]);
        }
        rows = mergedTreeRows;
      }
    } else if (sheetName === "TaskLogs_Pohon") {
      // Concurrency & Persistence Protection:
      // Riwayat log pohon di TaskLogs_Pohon tidak boleh dihapus atau ditimpa kosong!
      // Selalu gabungkan (merge / append) berdasarkan LogID (col 0).
      var existingLogData = sheet.getDataRange().getValues();
      if (existingLogData.length > 1) {
        var existingLogMap = {};
        for (var exl = 1; exl < existingLogData.length; exl++) {
          var exlRow = existingLogData[exl];
          var exlId = String(exlRow[0] || "").trim();
          if (exlId && exlId !== "LogID") existingLogMap[exlId] = exlRow;
        }
        for (var inL = 1; inL < rows.length; inL++) {
          var inLogRow = rows[inL];
          var inLogId = String(inLogRow[0] || "").trim();
          if (inLogId && inLogId !== "LogID") {
            existingLogMap[inLogId] = inLogRow;
          }
        }
        var mergedLogRows = [rows[0]];
        for (var lKey in existingLogMap) {
          mergedLogRows.push(existingLogMap[lKey]);
        }
        rows = mergedLogRows;
      }
    } else if (sheetName === "Users") {
      var existingUserData = sheet.getDataRange().getValues();
      if (existingUserData.length > 1) {
        var existingUserMap = {};
        for (var exu = 1; exu < existingUserData.length; exu++) {
          var exuRow = existingUserData[exu];
          var exuId = String(exuRow[0] || "").trim();
          if (exuId && exuId !== "ID") existingUserMap[exuId] = exuRow;
        }
        for (var inU = 1; inU < rows.length; inU++) {
          var inURow = rows[inU];
          var inUId = String(inURow[0] || "").trim();
          if (inUId && inUId !== "ID") {
            if (existingUserMap[inUId]) {
              var mergedURow = existingUserMap[inUId].slice(0);
              for (var uc = 0; uc < inURow.length; uc++) {
                if (inURow[uc] !== "" && inURow[uc] !== null && inURow[uc] !== undefined) {
                  mergedURow[uc] = inURow[uc];
                }
              }
              existingUserMap[inUId] = mergedURow;
            } else {
              existingUserMap[inUId] = inURow;
            }
          }
        }
        var mergedUserRows = [rows[0]];
        for (var uKey in existingUserMap) {
          mergedUserRows.push(existingUserMap[uKey]);
        }
        rows = mergedUserRows;
      }
    } else if (sheetName === "PekerjaanTambahan_PLH") {
      // Konversi foto base64 ke Google Drive & lindungi riwayat pekerjaan tambahan PLH berdasarkan ID (col 0)
      for (var ar = 1; ar < rows.length; ar++) {
        var aRow = rows[ar];
        if (aRow && aRow[9] && typeof aRow[9] === "string" && (aRow[9].indexOf("data:image") === 0 || aRow[9].length > 500)) {
          var adhocStaff = (aRow[3] || "plh").toString().replace(/\\s+/g, "_");
          aRow[9] = saveBase64ImageToDrive(aRow[9], "tambahan_PLH_" + adhocStaff + "_" + ar + "_" + (new Date().getTime()) + ".jpg");
        }
      }

      var existingAdhocData = sheet.getDataRange().getValues();
      if (existingAdhocData.length > 1) {
        var existingAdhocMap = {};
        for (var exa = 1; exa < existingAdhocData.length; exa++) {
          var exaRow = existingAdhocData[exa];
          var exaId = String(exaRow[0] || "").trim();
          if (exaId && exaId !== "ID") existingAdhocMap[exaId] = exaRow;
        }
        for (var inA = 1; inA < rows.length; inA++) {
          var inARow = rows[inA];
          var inAId = String(inARow[0] || "").trim();
          if (inAId && inAId !== "ID") {
            if (existingAdhocMap[inAId]) {
              var mergedARow = existingAdhocMap[inAId].slice(0);
              for (var ac = 0; ac < inARow.length; ac++) {
                if (inARow[ac] !== "" && inARow[ac] !== null && inARow[ac] !== undefined) {
                  mergedARow[ac] = inARow[ac];
                }
              }
              existingAdhocMap[inAId] = mergedARow;
            } else {
              existingAdhocMap[inAId] = inARow;
            }
          }
        }
        var mergedAdhocRows = [rows[0]];
        for (var aKey in existingAdhocMap) {
          mergedAdhocRows.push(existingAdhocMap[aKey]);
        }
        rows = mergedAdhocRows;
      }
    }

    // Normalisasi setiap baris agar panjang kolom seragam dengan header (mencegah error dimensi setValues)
    var targetCols = rows[0].length;
    var safeRows = [];
    for (var nr = 0; nr < rows.length; nr++) {
      var rItem = rows[nr] || [];
      var cleanRow = [];
      for (var nc = 0; nc < targetCols; nc++) {
        var val = rItem[nc];
        cleanRow.push(val === undefined || val === null ? "" : val);
      }
      safeRows.push(cleanRow);
    }

    // Tulis data secara aman langsung ke sheet tanpa clearContents di awal
    sheet.getRange(1, 1, safeRows.length, targetCols).setValues(safeRows);
    
    // Hanya hapus baris sisa di bawahnya jika data lama memiliki lebih banyak baris
    var prevLastRow = sheet.getLastRow();
    if (prevLastRow > safeRows.length) {
      sheet.getRange(safeRows.length + 1, 1, prevLastRow - safeRows.length, targetCols).clearContent();
    }
    
    // Style header row
    var headerRange = sheet.getRange(1, 1, 1, targetCols);
    headerRange.setBackground("#0f172a");
    headerRange.setFontColor("#FFFFFF");
    headerRange.setFontWeight("bold");
  }
}

// Fitur Khusus: Konversi semua sel Base64 lama di sheet TaskLogs menjadi file Google Drive
function convertExistingBase64PhotosToDrive() {
  var ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheetByName("TaskLogs");
  if (!sheet || sheet.getLastRow() <= 1) {
    SpreadsheetApp.getUi().alert("Info", "Sheet TaskLogs belum memiliki baris data.", SpreadsheetApp.getUi().ButtonSet.OK);
    return;
  }
  
  var lastRow = sheet.getLastRow();
  var convertedCount = 0;
  var photoCol = sheet.getLastColumn() >= 20 ? 14 : 13; // Kolom N (14) atau M (13)
  var photoRange = sheet.getRange(2, photoCol, lastRow - 1, 1);
  var values = photoRange.getValues();
  
  for (var i = 0; i < values.length; i++) {
    var cellValue = String(values[i][0] || "").trim();
    if (cellValue && (cellValue.indexOf("data:image") === 0 || cellValue.length > 500)) {
      var staffName = sheet.getRange(i + 2, 5).getValue() || "staff";
      var fn = "bukti_" + String(staffName).replace(/\s+/g, "_") + "_" + (i + 1) + ".jpg";
      var driveLink = saveBase64ImageToDrive(cellValue, fn);
      values[i][0] = driveLink;
      convertedCount++;
    }
  }
  
  if (convertedCount > 0) {
    photoRange.setValues(values);
    SpreadsheetApp.getUi().alert("Berhasil!", convertedCount + " foto base64 berhasil diunggah ke Google Drive dan diperbarui menjadi link Drive di sheet!", SpreadsheetApp.getUi().ButtonSet.OK);
  } else {
    SpreadsheetApp.getUi().alert("Info", "Semua foto di sheet TaskLogs sudah berupa Link Google Drive atau kosong. Tidak ada data base64.", SpreadsheetApp.getUi().ButtonSet.OK);
  }
}

// Cek statistik jumlah baris data
function checkDatabaseStats() {
  var ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheets = ["Users", "MasterTask", "MasterTask_PLH", "TaskLogs", "TaskLogs_PLH", "PekerjaanTambahan_PLH", "JobBareng", "JobBareng_PLH", "WorkOrder_Pohon", "TaskLogs_Pohon", "DinasRequests", "PeerInspections", "WeeklyScores", "WeeklyScores_PLH"];
  var report = "📊 STATISTIK DATA LAZUARDI FM:\\n\\n";
  sheets.forEach(function(name) {
    var s = ss.getSheetByName(name);
    var count = s ? Math.max(0, s.getLastRow() - 1) : 0;
    report += "• " + name + ": " + count + " data\\n";
  });
  SpreadsheetApp.getUi().alert("Status Data", report, SpreadsheetApp.getUi().ButtonSet.OK);
}

// Bersihkan baris kosong di bawah data
function cleanupEmptyRows() {
  var ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(SPREADSHEET_ID);
  ss.getSheets().forEach(function(sheet) {
    var maxRows = sheet.getMaxRows();
    var lastRow = sheet.getLastRow();
    if (maxRows > lastRow + 5 && lastRow > 0) {
      sheet.deleteRows(lastRow + 6, maxRows - (lastRow + 5));
    }
  });
  SpreadsheetApp.getUi().alert("Selesai", "Baris kosong berhasil dirapikan!", SpreadsheetApp.getUi().ButtonSet.OK);
}
`;

// In-flight guard to prevent duplicate concurrent pull requests
let activePullPromise: Promise<SyncResult> | null = null;
let activePullIsFull = false;
let lastFullPullTimestamp = 0;

export const GoogleSheetsService = {
  // Check if active access token or web app is available
  hasToken: (): boolean => {
    return !!getCachedAccessToken() || !!StorageService.getSyncConfig().webAppUrl;
  },

  // Upload photo to Google Drive folder
  uploadPhotoToDrive: async (
    dataUrl: string,
    filename: string
  ): Promise<{ driveUrl: string; fileId?: string }> => {
    if (!dataUrl) return { driveUrl: '' };
    if (dataUrl.startsWith('http://') || dataUrl.startsWith('https://')) {
      const fileId = extractGoogleDriveFileId(dataUrl);
      return { driveUrl: dataUrl, fileId: fileId || undefined };
    }

    const syncConfig = StorageService.getSyncConfig();
    const token = getCachedAccessToken();

    // 1. Try Apps Script Web App upload (if configured)
    if (syncConfig.webAppUrl && syncConfig.webAppUrl.startsWith('http')) {
      try {
        const res = await fetch(syncConfig.webAppUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'uploadPhoto',
            base64: dataUrl,
            filename: filename || `lz_bukti_${Date.now()}.jpg`,
          }),
        });
        const resJson = await res.json();
        if (resJson && resJson.success && (resJson.driveUrl || resJson.webViewLink)) {
          const driveUrl = resJson.driveUrl || resJson.webViewLink;
          const fileId = resJson.fileId || extractGoogleDriveFileId(driveUrl);
          return { driveUrl, fileId: fileId || undefined };
        }
      } catch (err) {
        console.warn('Apps Script photo upload fallback to API/local:', err);
      }
    }

    // 2. Direct Google Drive REST API with Token
    if (token) {
      try {
        const blob = dataURLtoBlob(dataUrl);
        const metadata = {
          name: filename || `lz_bukti_${Date.now()}.jpg`,
          parents: [DRIVE_FOLDER_ID],
          mimeType: 'image/jpeg',
        };

        const formData = new FormData();
        formData.append(
          'metadata',
          new Blob([JSON.stringify(metadata)], { type: 'application/json' })
        );
        formData.append('file', blob);

        const response = await fetch(
          'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink,webContentLink',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
            },
            body: formData,
          }
        );

        if (response.ok) {
          const result = await response.json();
          const driveUrl =
            result.webViewLink ||
            `https://drive.google.com/file/d/${result.id}/view?usp=sharing`;
          return { driveUrl, fileId: result.id };
        }
      } catch (err) {
        console.error('Error uploading photo to Drive API:', err);
      }
    }

    // Fallback: return dataUrl for instant local preview
    return { driveUrl: dataUrl };
  },

  isProcessingQueue: false,

  // Background queue processor to ensure 100% reliable delivery of pending items
  processPendingQueue: async (): Promise<void> => {
    if (GoogleSheetsService.isProcessingQueue) return;
    const queue = StorageService.getPendingQueue();
    if (!queue || queue.length === 0) return;

    const syncConfig = StorageService.getSyncConfig();
    if (!syncConfig.webAppUrl || !syncConfig.webAppUrl.startsWith('http')) return;

    GoogleSheetsService.isProcessingQueue = true;
    try {
      for (const item of queue) {
        try {
          if (item.type === 'logTask' && item.payload?.logRow) {
            const logDivision =
              item.payload.log?.division ||
              (String(item.payload.logRow?.[20] || '').toUpperCase() === 'PLH' ? 'PLH' : 'OB');
            const res = await fetch(syncConfig.webAppUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: JSON.stringify({
                action: 'logTask',
                division: logDivision,
                logRow: item.payload.logRow,
              }),
            });
            if (res.ok) {
              const resJson = await res.json();
              if (resJson && resJson.photoUrl && resJson.photoUrl.startsWith('http')) {
                if (item.payload.log) {
                  item.payload.log.photoUrl = resJson.photoUrl;
                  StorageService.updateTaskLog(item.payload.log);
                }
              }
              StorageService.removeFromPendingQueue(item.id);
            } else {
              StorageService.incrementPendingRetry(item.id);
              break;
            }
          } else if (item.type === 'peerInspection' && item.payload?.peerRow) {
            const res = await fetch(syncConfig.webAppUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: JSON.stringify({
                action: 'logPeerInspection',
                inspectionRow: item.payload.peerRow,
              }),
            });
            if (res.ok) {
              const resJson = await res.json();
              if (resJson && resJson.photoUrl && resJson.photoUrl.startsWith('http')) {
                if (item.payload.inspection) {
                  item.payload.inspection.photoUrl = resJson.photoUrl;
                  StorageService.updatePeerInspection(item.payload.inspection);
                }
              }
              StorageService.removeFromPendingQueue(item.id);
            } else {
              StorageService.incrementPendingRetry(item.id);
              break;
            }
          } else if (item.type === 'dinas' && item.payload?.dinasRequests) {
            const res = await fetch(syncConfig.webAppUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: JSON.stringify({
                action: 'saveDinas',
                dinasRequests: item.payload.dinasRequests,
              }),
            });
            if (res.ok) {
              StorageService.removeFromPendingQueue(item.id);
            } else {
              StorageService.incrementPendingRetry(item.id);
              break;
            }
          } else if (item.type === 'weeklyScore' && item.payload?.weeklyScores) {
            const res = await fetch(syncConfig.webAppUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: JSON.stringify({
                action: 'saveWeeklyScores',
                weeklyScores: item.payload.weeklyScores,
              }),
            });
            if (res.ok) {
              StorageService.removeFromPendingQueue(item.id);
            } else {
              StorageService.incrementPendingRetry(item.id);
              break;
            }
          } else if (item.type === 'jobBareng' && item.payload?.jobBareng) {
            const res = await fetch(syncConfig.webAppUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: JSON.stringify({
                action: 'saveJobBareng',
                jobBareng: item.payload.jobBareng,
              }),
            });
            if (res.ok) {
              StorageService.removeFromPendingQueue(item.id);
            } else {
              StorageService.incrementPendingRetry(item.id);
              break;
            }
          } else if (item.type === 'adhocTasks' && item.payload?.adhocTasks) {
            const res = await fetch(syncConfig.webAppUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: JSON.stringify({
                action: 'saveAdhocTasks',
                adhocTasks: item.payload.adhocTasks,
              }),
            });
            if (res.ok) {
              StorageService.removeFromPendingQueue(item.id);
            } else {
              StorageService.incrementPendingRetry(item.id);
              break;
            }
          }
        } catch (itemErr) {
          StorageService.incrementPendingRetry(item.id);
          break; // Stop loop on network error to allow retry on next interval
        }
      }
    } finally {
      GoogleSheetsService.isProcessingQueue = false;
    }
  },

  // Real-time single TaskLog direct append to Google Sheet with Queue & Retry
  logTaskToSheets: async (log: TaskLog): Promise<void> => {
    const syncConfig = StorageService.getSyncConfig();
    const token = getCachedAccessToken();
    const isLate = log.isLate || log.status === 'Terlambat';
    const hasReason = Boolean(log.lateReason && log.lateReason.trim().length > 0);
    const lateReportStatus = isLate
      ? hasReason
        ? 'SUDAH LAPOR ALASAN'
        : 'BELUM LAPOR ALASAN'
      : log.status === 'Dinas Luar'
      ? 'DINAS LUAR'
      : 'TEPAT WAKTU';

    const logTaskDisplay = log.taskId ? `[${log.taskId}] ${log.taskTitle || ''}` : (log.taskTitle || '');

    // For webAppUrl (Apps Script), Apps Script handles base64 image-to-Drive conversion directly in action="logTask"
    // Only use separate uploadPhotoToDrive if NOT using webAppUrl or if already a Drive link
    let photoUrlToSave = log.photoUrl || '';
    if (!syncConfig.webAppUrl && photoUrlToSave.startsWith('data:')) {
      try {
        const staff = (log.userName || 'staff').replace(/\s+/g, '_');
        const filename = `bukti_${staff}_${log.id}_${Date.now()}.jpg`;
        const uploadResult = await GoogleSheetsService.uploadPhotoToDrive(photoUrlToSave, filename);
        if (uploadResult.driveUrl && uploadResult.driveUrl.startsWith('http')) {
          photoUrlToSave = uploadResult.driveUrl;
          log.photoUrl = uploadResult.driveUrl;
          if (uploadResult.fileId) log.driveFileId = uploadResult.fileId;
          StorageService.updateTaskLog(log);
        }
      } catch (err) {
        console.warn('Auto upload photo on logTaskToSheets:', err);
      }
    } else if (photoUrlToSave === '[Bukti Foto Tersimpan di Perangkat]') {
      if (log.driveFileId) {
        photoUrlToSave = `https://drive.google.com/file/d/${log.driveFileId}/view`;
        log.photoUrl = photoUrlToSave;
        StorageService.updateTaskLog(log);
      }
    }

    const logRow = [
      log.id,
      log.timestamp,
      log.date,
      log.userId,
      log.userName,
      log.unit,
      logTaskDisplay,
      log.category,
      log.timingType,
      log.status,
      isLate ? 'YA' : 'TIDAK',
      log.lateReason || '',
      lateReportStatus,
      photoUrlToSave,
      log.notes || '',
      log.kordinatorScore || '',
      log.kordinatorNotes || '',
      log.peerInspectorName || '',
      (log as any).peerStatus || log.peerScore || '',
      log.peerNotes || '',
      log.division || 'OB',
    ];

    // Enqueue to pending queue first for offline resilience (avoid duplicating heavy base64 inside both logRow & log payload)
    StorageService.addToPendingQueue({
      id: log.id,
      type: 'logTask',
      payload: { logRow, log: { ...log, photoUrl: photoUrlToSave.startsWith('http') ? photoUrlToSave : undefined } },
      timestamp: new Date().toISOString(),
    });

    // 1. Post to Apps Script Web App (if configured)
    if (syncConfig.webAppUrl && syncConfig.webAppUrl.startsWith('http')) {
      try {
        const res = await fetch(syncConfig.webAppUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'logTask',
            division: log.division || 'OB',
            logRow,
          }),
        });
        if (res.ok) {
          const resJson = await res.json();
          if (resJson && resJson.photoUrl && resJson.photoUrl.startsWith('http')) {
            log.photoUrl = resJson.photoUrl;
            StorageService.updateTaskLog(log);
            // Also update mirrored AdhocDailyTask drivePhotoUrl if applicable
            if (log.id.startsWith('tl-adhoc-') || log.taskId?.startsWith('adhoc-')) {
              const targetAdhocId = log.taskId?.startsWith('adhoc-') ? log.taskId : log.id.slice('tl-adhoc-'.length);
              const existingAdhoc = StorageService.getAdhocDailyTasks().find((a) => a.id === targetAdhocId);
              if (existingAdhoc) {
                StorageService.updateAdhocDailyTask({
                  ...existingAdhoc,
                  drivePhotoUrl: resJson.photoUrl,
                  photoUrl: resJson.photoUrl,
                });
              }
            }
          }
          // Remove from pending queue on verified delivery
          StorageService.removeFromPendingQueue(log.id);
        } else {
          StorageService.incrementPendingRetry(log.id);
        }
      } catch (err) {
        console.warn('Real-time task log post failed, queued for automatic background retry:', err);
        StorageService.incrementPendingRetry(log.id);
      }
    }

    // 2. Direct Google Sheets REST API append fallback (if OAuth token present)
    if (token) {
      const targetRestSheet = (log.division || '').toUpperCase() === 'PLH' ? 'TaskLogs_PLH' : 'TaskLogs';
      try {
        await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${targetRestSheet}!A:U:append?valueInputOption=USER_ENTERED`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              values: [logRow],
            }),
          }
        );
      } catch (err) {
        console.warn('Direct REST TaskLog append fallback error:', err);
      }
    }
  },

  // Real-time single PeerInspection direct append to Google Sheet with Queue
  logPeerInspectionToSheets: async (inspection: PeerInspection): Promise<void> => {
    const syncConfig = StorageService.getSyncConfig();
    const token = getCachedAccessToken();

    // Ensure photo is uploaded to Google Drive if still base64 data URL
    let photoUrlToSave = inspection.photoUrl || '';
    if (!syncConfig.webAppUrl && photoUrlToSave.startsWith('data:')) {
      try {
        const inspector = (inspection.inspectorName || 'inspector').replace(/\s+/g, '_');
        const filename = `inspeksi_${inspector}_${inspection.id}_${Date.now()}.jpg`;
        const uploadResult = await GoogleSheetsService.uploadPhotoToDrive(photoUrlToSave, filename);
        if (uploadResult.driveUrl && uploadResult.driveUrl.startsWith('http')) {
          photoUrlToSave = uploadResult.driveUrl;
          inspection.photoUrl = uploadResult.driveUrl;
          StorageService.updatePeerInspection(inspection);
        }
      } catch (err) {
        console.warn('Auto upload photo on logPeerInspectionToSheets:', err);
      }
    }

    const peerRow = [
      inspection.id,
      inspection.date,
      inspection.inspectorId,
      inspection.inspectorName,
      inspection.inspectorUnit,
      inspection.targetUserId,
      inspection.targetUserName,
      inspection.targetUnit,
      inspection.area || '',
      inspection.status || 'Sesuai Standar Kebersihan',
      inspection.notes || '',
      photoUrlToSave,
      JSON.stringify(inspection.checklistItems || []),
      inspection.timestamp,
    ];

    // Enqueue for reliability
    StorageService.addToPendingQueue({
      id: inspection.id,
      type: 'peerInspection',
      payload: { peerRow, inspection: { ...inspection, photoUrl: photoUrlToSave.startsWith('http') ? photoUrlToSave : undefined } },
      timestamp: new Date().toISOString(),
    });

    // 1. Post to Apps Script Web App (if configured)
    if (syncConfig.webAppUrl && syncConfig.webAppUrl.startsWith('http')) {
      try {
        const res = await fetch(syncConfig.webAppUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'logPeerInspection',
            inspectionRow: peerRow,
          }),
        });
        if (res.ok) {
          const resJson = await res.json();
          if (resJson && resJson.photoUrl && resJson.photoUrl.startsWith('http')) {
            inspection.photoUrl = resJson.photoUrl;
            StorageService.updatePeerInspection(inspection);
          }
          StorageService.removeFromPendingQueue(inspection.id);
        } else {
          StorageService.incrementPendingRetry(inspection.id);
        }
      } catch (err) {
        console.warn('Real-time peer inspection post failed, queued for automatic background retry:', err);
        StorageService.incrementPendingRetry(inspection.id);
      }
    }

    // 2. Direct Google Sheets REST API append fallback (if OAuth token present)
    if (token) {
      try {
        await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/PeerInspections!A:N:append?valueInputOption=USER_ENTERED`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              values: [peerRow],
            }),
          }
        );
      } catch (err) {
        console.warn('Direct REST PeerInspection append fallback error:', err);
      }
    }
  },

  // Lightweight Targeted Sync: Save Users only
  saveUsersToSheets: async (usersInput?: User[]): Promise<SyncResult> => {
    const syncConfig = StorageService.getSyncConfig();
    const token = getCachedAccessToken();
    const now = new Date().toISOString();
    const users = usersInput || StorageService.getUsers();
    const userRows = [
      ['ID', 'Username', 'Password', 'Name', 'Role', 'Unit', 'Status', 'Phone', 'Division', 'AssignedArea'],
      ...users.map((u) => [
        u.id,
        u.username,
        u.password || 'password123',
        u.name,
        u.role,
        u.unit,
        u.status,
        u.phone || '',
        u.division || 'OB',
        u.assignedArea || (u.division === 'PLH' ? 'Area Lingkungan' : 'Area Unit'),
      ]),
    ];

    if (syncConfig.webAppUrl && syncConfig.webAppUrl.startsWith('http')) {
      try {
        const res = await fetch(syncConfig.webAppUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'saveUsers', users: userRows }),
        });
        if (res.ok) {
          syncConfig.lastSyncTime = now;
          StorageService.saveSyncConfig(syncConfig);
          return { success: true, message: 'Data Users tersimpan di Google Sheet!', timestamp: now };
        }
      } catch (e) {
        console.warn('Targeted users sync failed:', e);
      }
    }

    if (token) {
      try {
        await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/Users!A1:J${userRows.length + 10}?valueInputOption=USER_ENTERED`,
          {
            method: 'PUT',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ values: userRows }),
          }
        );
        return { success: true, message: 'Data Users tersimpan via REST!', timestamp: now };
      } catch (err: any) {
        return { success: false, message: err.message, timestamp: now };
      }
    }

    return { success: true, message: 'Data Users tersimpan secara lokal.', timestamp: now };
  },

  // Lightweight Targeted Sync: Save MasterTasks only
  saveMasterTasksToSheets: async (tasksInput?: MasterTask[]): Promise<SyncResult> => {
    const syncConfig = StorageService.getSyncConfig();
    const token = getCachedAccessToken();
    const now = new Date().toISOString();
    const tasks = tasksInput || StorageService.getMasterTasks();
    const taskRows = [
      ['ID', 'Title', 'Unit', 'Category', 'TimingType', 'Instructions', 'PhotoRequired', 'IsActive', 'Area', 'Assignee', 'StandardPhotoURL', 'Division'],
      ...tasks.map((t) => [
        t.id,
        t.title,
        t.unit,
        t.category,
        t.timingType,
        t.instructions.join(' | '),
        t.photoRequired ? 'YA' : 'TIDAK',
        t.isActive ? 'AKTIF' : 'NONAKTIF',
        t.area || '',
        t.assignee || 'Semua Petugas',
        t.standardPhotoUrl || '',
        t.division || 'OB',
      ]),
    ];

    if (syncConfig.webAppUrl && syncConfig.webAppUrl.startsWith('http')) {
      try {
        const res = await fetch(syncConfig.webAppUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'saveMasterTasks', masterTasks: taskRows }),
        });
        if (res.ok) {
          syncConfig.lastSyncTime = now;
          StorageService.saveSyncConfig(syncConfig);
          return { success: true, message: 'MasterTask tersimpan di Google Sheet!', timestamp: now };
        }
      } catch (e) {
        console.warn('Targeted master task sync failed:', e);
      }
    }

    if (token) {
      try {
        await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/MasterTask!A1:L${taskRows.length + 10}?valueInputOption=USER_ENTERED`,
          {
            method: 'PUT',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ values: taskRows }),
          }
        );
        return { success: true, message: 'MasterTask tersimpan via REST!', timestamp: now };
      } catch (err: any) {
        return { success: false, message: err.message, timestamp: now };
      }
    }

    return { success: true, message: 'MasterTask tersimpan secara lokal.', timestamp: now };
  },

  // Lightweight Targeted Sync: Save JobBareng only
  saveJobBarengToSheets: async (jobsInput?: JobBareng[]): Promise<SyncResult> => {
    const syncConfig = StorageService.getSyncConfig();
    const token = getCachedAccessToken();
    const now = new Date().toISOString();
    const users = StorageService.getUsers();
    const jobs = jobsInput || StorageService.getJobBareng();
    const jobRows = [
      ['ID', 'Title', 'Description', 'Date', 'TargetUnit', 'TargetArea', 'Status', 'Participants', 'CompletedUsers', 'CreatedAt', 'AssignmentType', 'AssignedUsers', 'Division'],
      ...jobs.map((j) => {
        const participantDisplay = (j.participantNames && j.participantNames.length > 0)
          ? j.participantNames.join(', ')
          : j.participantIds.map((id) => {
              const u = users.find((user) => user.id === id || user.username === id);
              return u ? u.name : id;
            }).join(', ');

        const completedDisplay = (j.completedUserNames && j.completedUserNames.length > 0)
          ? j.completedUserNames.join(', ')
          : j.completedUserIds.map((id) => {
              const u = users.find((user) => user.id === id || user.username === id);
              return u ? u.name : id;
            }).join(', ');

        const assignedDisplay = (j.assignedUserNames && j.assignedUserNames.length > 0)
          ? j.assignedUserNames.join(', ')
          : (j.assignedUserIds || []).map((id) => {
              const u = users.find((user) => user.id === id || user.username === id);
              return u ? u.name : id;
            }).join(', ');

        return [
          j.id,
          j.title,
          j.description,
          j.date,
          j.targetUnit,
          j.targetArea,
          j.status,
          participantDisplay,
          completedDisplay,
          j.createdAt,
          j.assignmentType || 'all',
          assignedDisplay || 'Semua Petugas',
          j.division || 'OB',
        ];
      }),
    ];

    if (syncConfig.webAppUrl && syncConfig.webAppUrl.startsWith('http')) {
      try {
        const res = await fetch(syncConfig.webAppUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'saveJobBareng', jobBareng: jobRows }),
        });
        if (res.ok) {
          syncConfig.lastSyncTime = now;
          StorageService.saveSyncConfig(syncConfig);
          return { success: true, message: 'Job Bareng tersimpan di Google Sheet!', timestamp: now };
        }
      } catch (e) {
        console.warn('Targeted job bareng sync failed:', e);
      }
    }

    if (token) {
      try {
        await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/JobBareng!A1:M${jobRows.length + 10}?valueInputOption=USER_ENTERED`,
          {
            method: 'PUT',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ values: jobRows }),
          }
        );
        return { success: true, message: 'Job Bareng tersimpan via REST!', timestamp: now };
      } catch (err: any) {
        return { success: false, message: err.message, timestamp: now };
      }
    }

    return { success: true, message: 'Job Bareng tersimpan secara lokal.', timestamp: now };
  },

  // Lightweight Targeted Sync: Save DinasRequests only
  saveDinasToSheets: async (dinasInput?: DinasRequest[]): Promise<SyncResult> => {
    const syncConfig = StorageService.getSyncConfig();
    const token = getCachedAccessToken();
    const now = new Date().toISOString();
    const dinas = dinasInput || StorageService.getDinasRequests();
    const dinasRows = [
      ['ID', 'Date', 'UserID', 'UserName', 'Unit', 'Reason', 'Destination', 'Status', 'ApprovedBy', 'ApprovedAt', 'CreatedAt'],
      ...dinas.map((d) => [
        d.id,
        d.date,
        d.userId,
        d.userName,
        d.unit,
        d.reason,
        d.destination,
        d.status,
        d.approvedByName || d.approvedBy || '',
        d.approvedAt || '',
        d.createdAt,
      ]),
    ];

    if (syncConfig.webAppUrl && syncConfig.webAppUrl.startsWith('http')) {
      try {
        const res = await fetch(syncConfig.webAppUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'saveDinas', dinasRequests: dinasRows }),
        });
        if (res.ok) {
          syncConfig.lastSyncTime = now;
          StorageService.saveSyncConfig(syncConfig);
          return { success: true, message: 'Dinas Requests tersimpan di Google Sheet!', timestamp: now };
        }
      } catch (e) {
        console.warn('Targeted dinas sync failed:', e);
      }
    }

    if (token) {
      try {
        await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/DinasRequests!A1:K${dinasRows.length + 10}?valueInputOption=USER_ENTERED`,
          {
            method: 'PUT',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ values: dinasRows }),
          }
        );
        return { success: true, message: 'Dinas Requests tersimpan via REST!', timestamp: now };
      } catch (err: any) {
        return { success: false, message: err.message, timestamp: now };
      }
    }

    return { success: true, message: 'Dinas Requests tersimpan secara lokal.', timestamp: now };
  },

  // Lightweight Targeted Sync: Save WeeklyScores only
  saveWeeklyScoresToSheets: async (scoresInput?: WeeklyScore[]): Promise<SyncResult> => {
    const syncConfig = StorageService.getSyncConfig();
    const token = getCachedAccessToken();
    const now = new Date().toISOString();
    const scores = scoresInput || StorageService.getWeeklyScores();
    const weeklyRows = [
      ['ID', 'UserID', 'UserName', 'Unit', 'SaturdayDate', 'Year', 'DateRange', 'Score', 'KordinatorName', 'CategoryScoresJSON', 'Notes', 'Timestamp'],
      ...scores.map((w) => [
        w.id,
        w.userId,
        w.userName,
        w.unit,
        w.saturdayDate || '',
        w.year,
        w.dateRange || '',
        w.score,
        w.kordinatorName,
        JSON.stringify(w.categoryScores || {}),
        w.notes,
        w.timestamp,
      ]),
    ];

    if (syncConfig.webAppUrl && syncConfig.webAppUrl.startsWith('http')) {
      try {
        const res = await fetch(syncConfig.webAppUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'saveWeeklyScores', weeklyScores: weeklyRows }),
        });
        if (res.ok) {
          syncConfig.lastSyncTime = now;
          StorageService.saveSyncConfig(syncConfig);
          return { success: true, message: 'Penilaian mingguan tersimpan di Google Sheet!', timestamp: now };
        }
      } catch (e) {
        console.warn('Targeted weekly scores sync failed:', e);
      }
    }

    if (token) {
      try {
        await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/WeeklyScores!A1:L${weeklyRows.length + 10}?valueInputOption=USER_ENTERED`,
          {
            method: 'PUT',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ values: weeklyRows }),
          }
        );
        return { success: true, message: 'Penilaian mingguan tersimpan via REST!', timestamp: now };
      } catch (err: any) {
        return { success: false, message: err.message, timestamp: now };
      }
    }

    return { success: true, message: 'Penilaian mingguan tersimpan secara lokal.', timestamp: now };
  },

  // Lightweight Targeted Sync: Save AdhocDailyTasks (Tugas Tambahan / Inisiatif PLH -> PekerjaanTambahan_PLH + TaskLogs_PLH)
  saveAdhocDailyTasksToSheets: async (tasksInput?: AdhocDailyTask[]): Promise<SyncResult> => {
    const syncConfig = StorageService.getSyncConfig();
    const token = getCachedAccessToken();
    const now = new Date().toISOString();
    const tasks = tasksInput || StorageService.getAdhocDailyTasks();
    if (!tasks || tasks.length === 0) {
      return { success: true, message: 'Belum ada data tugas tambahan.', timestamp: now };
    }

    // Ensure every AdhocDailyTask has a mirrored TaskLog entry in local storage (using Drive link if available)
    const currentLogs = StorageService.getTaskLogs();
    const logsById = new Map(currentLogs.map((l) => [l.id, l]));
    let logsChanged = false;
    for (const t of tasks) {
      const mirrored = StorageService.buildTaskLogFromAdhoc(t);
      const existingLog = logsById.get(mirrored.id);
      if (!existingLog) {
        currentLogs.unshift(mirrored);
        logsById.set(mirrored.id, mirrored);
        logsChanged = true;
      } else if (existingLog.photoUrl && existingLog.photoUrl.startsWith('http') && !t.drivePhotoUrl) {
        t.drivePhotoUrl = existingLog.photoUrl;
        t.photoUrl = existingLog.photoUrl;
      }
    }
    if (logsChanged) {
      StorageService.saveTaskLogs(currentLogs);
    }

    const rows = [
      ['ID', 'Date', 'UserID', 'UserName', 'Division', 'Area', 'Title', 'Notes', 'EstimatedMinutes', 'PhotoURL', 'Status', 'CompletedAt', 'CreatedAt'],
      ...tasks.map((t) => {
        const linkedLog = logsById.get(`tl-adhoc-${t.id}`);
        const linkedHttp = linkedLog?.photoUrl?.startsWith('http') ? linkedLog.photoUrl : '';
        return [
          t.id,
          t.date,
          t.userId,
          t.userName,
          t.division || 'PLH',
          t.area || '',
          t.title,
          t.notes || '',
          t.estimatedMinutes || 30,
          t.drivePhotoUrl || linkedHttp || t.photoUrl || '',
          t.status,
          t.completedAt || '',
          t.createdAt || now,
        ];
      }),
    ];

    const queueId = 'adhoc-sync-batch';
    StorageService.addToPendingQueue({
      id: queueId,
      type: 'adhocTasks',
      payload: { adhocTasks: rows },
      timestamp: now,
    });

    if (syncConfig.webAppUrl && syncConfig.webAppUrl.startsWith('http')) {
      try {
        const res = await fetch(syncConfig.webAppUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'saveAdhocTasks',
            adhocTasks: rows,
          }),
        });
        if (res.ok) {
          StorageService.removeFromPendingQueue(queueId);
          syncConfig.lastSyncTime = now;
          StorageService.saveSyncConfig(syncConfig);
          return { success: true, message: 'Tugas tambahan PLH tersimpan di PekerjaanTambahan_PLH & TaskLogs_PLH!', timestamp: now };
        }
        StorageService.incrementPendingRetry(queueId);
      } catch (e) {
        console.warn('Adhoc tasks sync failed, queued for retry:', e);
        StorageService.incrementPendingRetry(queueId);
      }
    }

    if (token) {
      try {
        await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/PekerjaanTambahan_PLH!A1:M${rows.length + 10}?valueInputOption=USER_ENTERED`,
          {
            method: 'PUT',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ values: rows }),
          }
        );
        StorageService.removeFromPendingQueue(queueId);
        return { success: true, message: 'Tugas tambahan PLH tersimpan via REST API!', timestamp: now };
      } catch (err: any) {
        console.warn('Direct REST AdhocTasks sync failed:', err);
      }
    }

    return { success: true, message: 'Tugas tambahan tersimpan secara lokal & masuk antrean sinkronisasi.', timestamp: now };
  },

  // Lightweight Targeted Sync: Save TreeWorkOrders only
  saveTreeWorkOrdersToSheets: async (treeOrdersInput?: TreeWorkOrder[]): Promise<SyncResult> => {
    const syncConfig = StorageService.getSyncConfig();
    const token = getCachedAccessToken();
    const now = new Date().toISOString();
    const treeOrders = treeOrdersInput || StorageService.getTreeWorkOrders();
    if (!treeOrders || treeOrders.length === 0) {
      console.warn('Safety guard: Aborting saveTreeWorkOrdersToSheets because tree list is empty to prevent wiping Google Sheet!');
      return { success: true, message: 'Daftar pohon kosong, dibatalkan demi keamanan data.', timestamp: now };
    }
    const treeHeader = [
      'ID', 'Date', 'Area', 'TreeName', 'Condition', 'TreatmentNeeded',
      'HandlerType', 'VendorName', 'VendorCost', 'ScheduledWeek', 'Urgency',
      'Status', 'Notes', 'PhotoBeforeURL', 'PhotoAfterURL', 'ReportedBy', 'ReportedByName',
      'LastCheckedDate', 'LastCheckedTime', 'LastCheckedByName', 'CheckStatusToday', 'InspectionNotes',
      'CompletedAt', 'CompletedByName', 'CreatedAt',
      'TreatmentStatus', 'HandledByName', 'HandledAt', 'TreatmentReport',
      'DrivePhotoBeforeURL', 'DrivePhotoAfterURL', 'InspectionHistoryJSON',
      'StandardPhotoURL', 'StandardPhotoAngleGuide', 'StandardInstructions',
    ];
    const treeRows = [
      treeHeader,
      ...treeOrders.map((to) => [
        to.id,
        to.date,
        to.area,
        to.treeName,
        to.condition,
        to.treatmentNeeded,
        to.handlerType,
        to.vendorName || '',
        to.vendorCost || 0,
        to.scheduledWeek || '',
        to.urgency,
        to.status,
        to.notes || to.inspectionNotes || '',
        to.drivePhotoBeforeUrl || to.photoBeforeUrl || '',
        to.drivePhotoAfterUrl || to.photoAfterUrl || '',
        to.reportedBy || '',
        to.reportedByName || '',
        to.lastCheckedDate || '',
        to.lastCheckedTime || '',
        to.lastCheckedByName || '',
        to.checkStatusToday || 'Belum Dicek',
        to.inspectionNotes || to.notes || '',
        to.completedAt || '',
        to.completedByName || '',
        to.createdAt || now,
        to.treatmentStatus || '',
        to.handledByName || '',
        to.handledAt || '',
        to.treatmentReport || '',
        to.drivePhotoBeforeUrl || to.photoBeforeUrl || '',
        to.drivePhotoAfterUrl || to.photoAfterUrl || '',
        JSON.stringify(to.inspectionHistory || []),
        to.standardPhotoUrl || '',
        to.standardPhotoAngleGuide || '',
        (to.standardInstructions || []).join(' | '),
      ]),
    ];

    const treeLogHeader = [
      'LogID', 'TreeID', 'TreeName', 'Area', 'Date', 'Time',
      'InspectorID', 'InspectorName', 'Condition', 'CheckStatus',
      'TreatmentStatus', 'TreatmentNeeded', 'HandledByName', 'HandledAt',
      'TreatmentReport', 'Notes', 'PhotoBeforeURL', 'PhotoAfterURL',
      'DrivePhotoBeforeURL', 'DrivePhotoAfterURL', 'Timestamp'
    ];
    const treeLogRows = [
      treeLogHeader,
      ...treeOrders.flatMap((to) => (to.inspectionHistory || []).map((rec) => [
        rec.id,
        to.id,
        to.treeName,
        to.area,
        rec.date,
        rec.time,
        rec.inspectorId,
        rec.inspectorName,
        rec.condition,
        rec.checkStatus,
        rec.treatmentStatus || '',
        rec.treatmentNeeded || '',
        rec.handledByName || '',
        rec.handledAt || '',
        rec.treatmentReport || '',
        rec.notes || to.inspectionNotes || to.notes || '',
        rec.drivePhotoBeforeUrl || rec.photoBeforeUrl || '',
        rec.drivePhotoAfterUrl || rec.photoAfterUrl || '',
        rec.drivePhotoBeforeUrl || rec.photoBeforeUrl || '',
        rec.drivePhotoAfterUrl || rec.photoAfterUrl || '',
        rec.timestamp || '',
      ])),
    ];

    if (syncConfig.webAppUrl && syncConfig.webAppUrl.startsWith('http')) {
      try {
        const res = await fetch(syncConfig.webAppUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'saveWorkOrderPohon',
            workOrderPohon: treeRows,
            taskLogsPohon: treeLogRows.length > 1 ? treeLogRows : undefined,
          }),
        });
        if (res.ok) {
          syncConfig.lastSyncTime = now;
          StorageService.saveSyncConfig(syncConfig);
          return { success: true, message: 'Data pohon & riwayat log tersimpan di WorkOrder_Pohon & TaskLogs_Pohon!', timestamp: now };
        }
      } catch (e) {
        console.warn('Targeted tree sync failed:', e);
      }
    }

    if (token) {
      try {
        const restCalls = [
          fetch(
            `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/WorkOrder_Pohon!A1:AI${treeRows.length + 10}?valueInputOption=USER_ENTERED`,
            {
              method: 'PUT',
              headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ values: treeRows }),
            }
          ),
        ];
        if (treeLogRows.length > 1) {
          restCalls.push(
            fetch(
              `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/TaskLogs_Pohon!A1:U${treeLogRows.length + 10}?valueInputOption=USER_ENTERED`,
              {
                method: 'PUT',
                headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ values: treeLogRows }),
              }
            )
          );
        }
        await Promise.all(restCalls);
        return { success: true, message: 'Data pohon & riwayat log tersimpan via REST ke WorkOrder_Pohon & TaskLogs_Pohon!', timestamp: now };
      } catch (err: any) {
        return { success: false, message: err.message, timestamp: now };
      }
    }

    return { success: true, message: 'Data pohon tersimpan secara lokal.', timestamp: now };
  },

  // Trigger remote database setup on Google Sheet
  triggerRemoteSetup: async (): Promise<SyncResult> => {
    const syncConfig = StorageService.getSyncConfig();
    const now = new Date().toISOString();

    if (syncConfig.webAppUrl && syncConfig.webAppUrl.startsWith('http')) {
      try {
        const setupUrl = `${syncConfig.webAppUrl}${syncConfig.webAppUrl.includes('?') ? '&' : '?'}action=setup`;
        const res = await fetch(setupUrl);
        const resJson = await res.json();
        if (resJson.success) {
          // Immediately pull fresh data
          await GoogleSheetsService.pullFromSheets();
          return {
            success: true,
            message: 'Database Google Sheet Lazuardi FM berhasil disetup & disinkronkan otomatis!',
            timestamp: now,
          };
        }
      } catch (err: any) {
        console.warn('Remote setup error:', err);
      }
    }

    // Fallback: push current local template to Sheets
    return await GoogleSheetsService.pushAllToSheets();
  },

  // Push all local data to Google Sheets (2-way sync: Push)
  pushAllToSheets: async (): Promise<SyncResult> => {
    const token = getCachedAccessToken();
    const syncConfig = StorageService.getSyncConfig();
    const now = new Date().toISOString();

    // 1. Prepare Users values (Include Password & AssignedArea column for direct sheet management)
    const users = StorageService.getUsers();
    const userRows = [
      ['ID', 'Username', 'Password', 'Name', 'Role', 'Unit', 'Status', 'Phone', 'Division', 'AssignedArea'],
      ...users.map((u) => [
        u.id,
        u.username,
        u.password || 'password123',
        u.name,
        u.role,
        u.unit,
        u.status,
        u.phone || '',
        u.division || 'OB',
        u.assignedArea || (u.division === 'PLH' ? 'Area Lingkungan' : 'Area Unit'),
      ]),
    ];

    // 2. Prepare MasterTask values (Split OB and PLH into separate sheets)
    const allTasks = StorageService.getMasterTasks();
    const mapTaskRow = (t: MasterTask) => [
      t.id,
      t.title,
      t.unit,
      t.category,
      t.timingType,
      t.instructions.join(' | '),
      t.photoRequired ? 'YA' : 'TIDAK',
      t.isActive ? 'AKTIF' : 'NONAKTIF',
      t.area || '',
      t.assignee || 'Semua Petugas',
      t.standardPhotoUrl || '',
      t.division || 'OB',
    ];

    const obTasks = allTasks.filter((t) => t.division !== 'PLH');
    const plhTasks = allTasks.filter((t) => t.division === 'PLH');

    const taskHeader = ['ID', 'Title', 'Unit', 'Category', 'TimingType', 'Instructions', 'PhotoRequired', 'IsActive', 'Area', 'Assignee', 'StandardPhotoURL', 'Division'];
    const obTaskRows = [taskHeader, ...obTasks.map(mapTaskRow)];
    const plhTaskRows = [taskHeader, ...plhTasks.map(mapTaskRow)];

    // 3. Prepare TaskLogs values (Split OB and PLH into separate sheets)
    // Backfill any AdhocDailyTask items that are not yet mirrored in TaskLogs so TaskLogs_PLH receives all historical entries
    const allLogs = StorageService.getTaskLogs();
    const localAdhocTasks = StorageService.getAdhocDailyTasks();
    if (localAdhocTasks.length > 0) {
      const existingLogIds = new Set(allLogs.map((l) => l.id));
      let adhocBackfilled = false;
      for (const a of localAdhocTasks) {
        const mirrored = StorageService.buildTaskLogFromAdhoc(a);
        if (!existingLogIds.has(mirrored.id)) {
          allLogs.unshift(mirrored);
          existingLogIds.add(mirrored.id);
          adhocBackfilled = true;
        }
      }
      if (adhocBackfilled) {
        StorageService.saveTaskLogs(allLogs);
      }
    }
    const mapLogRow = (l: TaskLog) => {
      const isLate = l.isLate || l.status === 'Terlambat';
      const hasReason = Boolean(l.lateReason && l.lateReason.trim().length > 0);
      const lateReportStatus = isLate
        ? hasReason
          ? 'SUDAH LAPOR ALASAN'
          : 'BELUM LAPOR ALASAN'
        : l.status === 'Dinas Luar'
        ? 'DINAS LUAR'
        : 'TEPAT WAKTU';
      const logTaskDisplay = l.taskId ? `[${l.taskId}] ${l.taskTitle || ''}` : (l.taskTitle || '');

      let safePhotoUrl = l.photoUrl || '';
      if (safePhotoUrl === '[Bukti Foto Tersimpan di Perangkat]') {
        safePhotoUrl = l.driveFileId ? `https://drive.google.com/file/d/${l.driveFileId}/view` : '';
      } else if (safePhotoUrl.startsWith('data:') && l.driveFileId) {
        safePhotoUrl = `https://drive.google.com/file/d/${l.driveFileId}/view`;
      }

      return [
        l.id,
        l.timestamp,
        l.date,
        l.userId,
        l.userName,
        l.unit,
        logTaskDisplay,
        l.category,
        l.timingType,
        l.status,
        isLate ? 'YA' : 'TIDAK',
        l.lateReason || '',
        lateReportStatus,
        safePhotoUrl,
        l.notes || '',
        l.kordinatorScore || '',
        l.kordinatorNotes || '',
        l.peerInspectorName || '',
        (l as any).peerStatus || l.peerScore || '',
        l.peerNotes || '',
        l.division || 'OB',
      ];
    };

    const logHeader = [
      'ID', 'Timestamp', 'Date', 'UserID', 'UserName', 'Unit',
      'TaskTitle', 'Category', 'TimingType', 'Status', 'IsLate',
      'LateReason', 'LateReportStatus', 'PhotoURL', 'Notes', 'KordinatorScore', 'KordinatorNotes',
      'PeerInspector', 'PeerStatus', 'PeerNotes', 'Division',
    ];

    const obLogs = allLogs.filter((l) => l.division !== 'PLH');
    const plhLogs = allLogs.filter((l) => l.division === 'PLH');
    const obLogRows = [logHeader, ...obLogs.map(mapLogRow)];
    const plhLogRows = [logHeader, ...plhLogs.map(mapLogRow)];

    // 3b. Prepare PekerjaanTambahan_PLH values (AdhocDailyTask)
    const adhocHeader = ['ID', 'Date', 'UserID', 'UserName', 'Division', 'Area', 'Title', 'Notes', 'EstimatedMinutes', 'PhotoURL', 'Status', 'CompletedAt', 'CreatedAt'];
    const adhocRows = [
      adhocHeader,
      ...localAdhocTasks.map((t) => [
        t.id,
        t.date,
        t.userId,
        t.userName,
        t.division || 'PLH',
        t.area || '',
        t.title,
        t.notes || '',
        t.estimatedMinutes || 30,
        t.drivePhotoUrl || t.photoUrl || '',
        t.status,
        t.completedAt || '',
        t.createdAt || now,
      ]),
    ];

    // 4. Prepare JobBareng values (Split OB and PLH into separate sheets)
    const allJobs = StorageService.getJobBareng();
    const mapJobRow = (j: JobBareng) => {
      const participantDisplay = (j.participantNames && j.participantNames.length > 0)
        ? j.participantNames.join(', ')
        : j.participantIds.map((id) => {
            const u = users.find((user) => user.id === id || user.username === id);
            return u ? u.name : id;
          }).join(', ');

      const completedDisplay = (j.completedUserNames && j.completedUserNames.length > 0)
        ? j.completedUserNames.join(', ')
        : j.completedUserIds.map((id) => {
            const u = users.find((user) => user.id === id || user.username === id);
            return u ? u.name : id;
          }).join(', ');

      const assignedDisplay = (j.assignedUserNames && j.assignedUserNames.length > 0)
        ? j.assignedUserNames.join(', ')
        : (j.assignedUserIds || []).map((id) => {
            const u = users.find((user) => user.id === id || user.username === id);
            return u ? u.name : id;
          }).join(', ');

      return [
        j.id,
        j.title,
        j.description,
        j.date,
        j.targetUnit,
        j.targetArea,
        j.status,
        participantDisplay,
        completedDisplay,
        j.createdAt,
        j.assignmentType || 'all',
        assignedDisplay || 'Semua Petugas',
        j.division || 'OB',
      ];
    };

    const jobHeader = ['ID', 'Title', 'Description', 'Date', 'TargetUnit', 'TargetArea', 'Status', 'Participants', 'CompletedUsers', 'CreatedAt', 'AssignmentType', 'AssignedUsers', 'Division'];
    const obJobs = allJobs.filter((j) => j.division !== 'PLH');
    const plhJobs = allJobs.filter((j) => j.division === 'PLH');
    const obJobRows = [jobHeader, ...obJobs.map(mapJobRow)];
    const plhJobRows = [jobHeader, ...plhJobs.map(mapJobRow)];

    // 5. Prepare Weekly Scores values (Split OB and PLH into separate sheets, include Kepala Unit & Akumulasi)
    const allWeeklyScores = StorageService.getWeeklyScores();
    const mapWeeklyRow = (w: WeeklyScore) => [
      w.id,
      w.userId,
      w.userName,
      w.unit,
      w.saturdayDate || w.dateRange || `Minggu ${w.weekNumber}`,
      w.year,
      w.dateRange || `Minggu ${w.weekNumber}`,
      w.score,
      w.kordinatorName || '',
      JSON.stringify(w.categoryScores || {}),
      w.notes || '',
      w.timestamp,
      w.evaluatorRole || 'kordinator',
      w.kordinatorScore !== undefined ? w.kordinatorScore : w.score,
      w.kepalaUnitScore !== undefined ? w.kepalaUnitScore : '',
      w.kepalaUnitName || '',
      w.kepalaUnitNotes || '',
      w.accumulatedScore !== undefined ? w.accumulatedScore : w.score,
    ];

    const weeklyHeader = [
      'ID', 'UserID', 'UserName', 'Unit', 'SaturdayDate', 'Year', 'DateRange',
      'Score', 'KordinatorName', 'CategoryScoresJSON', 'Notes', 'Timestamp',
      'EvaluatorRole', 'KordinatorScore', 'KepalaUnitScore', 'KepalaUnitName', 'KepalaUnitNotes', 'AccumulatedScore'
    ];
    const obScores = allWeeklyScores.filter((w) => {
      const u = users.find((usr) => usr.id === w.userId);
      return u?.division !== 'PLH';
    });
    const plhScores = allWeeklyScores.filter((w) => {
      const u = users.find((usr) => usr.id === w.userId);
      return u?.division === 'PLH';
    });
    const obWeeklyRows = [weeklyHeader, ...obScores.map(mapWeeklyRow)];
    const plhWeeklyRows = [weeklyHeader, ...plhScores.map(mapWeeklyRow)];

    // 6. Prepare WorkOrder_Pohon values (Khusus Pohon 5 Wilayah & Vendor Luar)
    const treeOrders = StorageService.getTreeWorkOrders();
    const treeHeader = [
      'ID', 'Date', 'Area', 'TreeName', 'Condition', 'TreatmentNeeded',
      'HandlerType', 'VendorName', 'VendorCost', 'ScheduledWeek', 'Urgency',
      'Status', 'Notes', 'PhotoBeforeURL', 'PhotoAfterURL', 'ReportedBy', 'ReportedByName',
      'LastCheckedDate', 'LastCheckedTime', 'LastCheckedByName', 'CheckStatusToday', 'InspectionNotes',
      'CompletedAt', 'CompletedByName', 'CreatedAt',
      'TreatmentStatus', 'HandledByName', 'HandledAt', 'TreatmentReport',
      'DrivePhotoBeforeURL', 'DrivePhotoAfterURL', 'InspectionHistoryJSON',
      'StandardPhotoURL', 'StandardPhotoAngleGuide', 'StandardInstructions',
    ];
    const workOrderRows = [
      treeHeader,
      ...treeOrders.map((to) => [
        to.id,
        to.date,
        to.area,
        to.treeName,
        to.condition,
        to.treatmentNeeded,
        to.handlerType,
        to.vendorName || '',
        to.vendorCost || 0,
        to.scheduledWeek || '',
        to.urgency,
        to.status,
        to.inspectionNotes || to.notes || '',
        to.drivePhotoBeforeUrl || to.photoBeforeUrl || '',
        to.drivePhotoAfterUrl || to.photoAfterUrl || '',
        to.reportedBy || '',
        to.reportedByName || '',
        to.lastCheckedDate || '',
        to.lastCheckedTime || '',
        to.lastCheckedByName || '',
        to.checkStatusToday || 'Belum Dicek',
        to.inspectionNotes || to.notes || '',
        to.completedAt || '',
        to.completedByName || '',
        to.createdAt || now,
        to.treatmentStatus || '',
        to.handledByName || '',
        to.handledAt || '',
        to.treatmentReport || '',
        to.drivePhotoBeforeUrl || to.photoBeforeUrl || '',
        to.drivePhotoAfterUrl || to.photoAfterUrl || '',
        JSON.stringify(to.inspectionHistory || []),
        to.standardPhotoUrl || '',
        to.standardPhotoAngleGuide || '',
        (to.standardInstructions || []).join(' | '),
      ]),
    ];

    // 6b. Prepare TaskLogs_Pohon values (Riwayat Log Pemeriksaan & Penanganan)
    const treeLogRows = [
      [
        'LogID', 'TreeID', 'TreeName', 'Area', 'Date', 'Time',
        'InspectorID', 'InspectorName', 'Condition', 'CheckStatus',
        'TreatmentStatus', 'TreatmentNeeded', 'HandledByName', 'HandledAt',
        'TreatmentReport', 'Notes', 'PhotoBeforeURL', 'PhotoAfterURL',
        'DrivePhotoBeforeURL', 'DrivePhotoAfterURL', 'Timestamp'
      ],
      ...treeOrders.flatMap((to) => (to.inspectionHistory || []).map((rec) => [
        rec.id,
        to.id,
        to.treeName,
        to.area,
        rec.date,
        rec.time,
        rec.inspectorId,
        rec.inspectorName,
        rec.condition,
        rec.checkStatus,
        rec.treatmentStatus || '',
        rec.treatmentNeeded || '',
        rec.handledByName || '',
        rec.handledAt || '',
        rec.treatmentReport || '',
        rec.notes || (rec.checkStatus === 'Perlu Penanganan' ? 'Perlu penanganan lanjutan' : 'Kondisi terpantau aman dan sehat.'),
        rec.drivePhotoBeforeUrl || rec.photoBeforeUrl || '',
        rec.drivePhotoAfterUrl || rec.photoAfterUrl || '',
        rec.drivePhotoBeforeUrl || rec.photoBeforeUrl || '',
        rec.drivePhotoAfterUrl || rec.photoAfterUrl || '',
        rec.timestamp || '',
      ])),
    ];

    // 7. Prepare Dinas Requests & Peer Inspections values
    const dinas = StorageService.getDinasRequests();
    const dinasRows = [
      ['ID', 'Date', 'UserID', 'UserName', 'Unit', 'Reason', 'Destination', 'Status', 'ApprovedBy', 'ApprovedAt', 'CreatedAt'],
      ...dinas.map((d) => [
        d.id,
        d.date,
        d.userId,
        d.userName,
        d.unit,
        d.reason,
        d.destination,
        d.status,
        d.approvedByName || '',
        d.approvedAt || '',
        d.createdAt,
      ]),
    ];

    const peerInspections = StorageService.getPeerInspections();
    const peerRows = [
      ['ID', 'Date', 'InspectorID', 'InspectorName', 'InspectorUnit', 'InspectedUserID', 'InspectedUserName', 'InspectedUnit', 'Area', 'Status', 'Notes', 'PhotoURL', 'ChecklistJSON', 'Timestamp'],
      ...peerInspections.map((p) => [
        p.id,
        p.date,
        p.inspectorId,
        p.inspectorName,
        p.inspectorUnit,
        p.targetUserId,
        p.targetUserName,
        p.targetUnit,
        p.area || '',
        p.status || 'Sesuai Standar Kebersihan',
        p.notes || '',
        p.photoUrl || '',
        JSON.stringify(p.checklistItems || []),
        p.timestamp,
      ]),
    ];

    // Check if Web App URL is provided for direct Apps Script push
    if (syncConfig.webAppUrl && syncConfig.webAppUrl.startsWith('http')) {
      try {
        const payload = {
          users: userRows,
          masterTasks: obTaskRows,
          masterTasks_plh: plhTaskRows,
          taskLogs: obLogRows,
          taskLogs_plh: plhLogRows,
          jobBareng: obJobRows,
          jobBareng_plh: plhJobRows,
          weeklyScores: obWeeklyRows,
          weeklyScores_plh: plhWeeklyRows,
          workOrderPohon: workOrderRows,
          taskLogsPohon: treeLogRows.length > 1 ? treeLogRows : undefined,
          adhocTasks: adhocRows.length > 1 ? adhocRows : undefined,
          dinasRequests: dinasRows,
          peerInspections: peerRows,
        };
        await fetch(syncConfig.webAppUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });

        syncConfig.lastSyncTime = now;
        syncConfig.isGoogleConnected = true;
        syncConfig.syncError = null;
        StorageService.saveSyncConfig(syncConfig);

        return {
          success: true,
          message: 'Data berhasil disinkronkan otomatis 2 arah ke Google Sheet (Sheet OB & PLH terpisah)!',
          timestamp: now,
        };
      } catch (err: any) {
        console.warn('Apps script push error, checking token:', err);
      }
    }

    if (!token) {
      syncConfig.lastSyncTime = now;
      StorageService.saveSyncConfig(syncConfig);
      return {
        success: true,
        message: 'Data tersimpan di penyimpanan lokal dan siap disinkronkan ke Spreadsheet.',
        timestamp: now,
      };
    }

    try {
      const batchData = [
        { range: 'Users!A1:J' + (userRows.length + 10), values: userRows },
        { range: 'MasterTask!A1:L' + (obTaskRows.length + 10), values: obTaskRows },
        { range: 'MasterTask_PLH!A1:L' + (plhTaskRows.length + 10), values: plhTaskRows },
        { range: 'TaskLogs!A1:U' + (obLogRows.length + 20), values: obLogRows },
        { range: 'TaskLogs_PLH!A1:U' + (plhLogRows.length + 20), values: plhLogRows },
        { range: 'JobBareng!A1:M' + (obJobRows.length + 10), values: obJobRows },
        { range: 'JobBareng_PLH!A1:M' + (plhJobRows.length + 10), values: plhJobRows },
        { range: 'WeeklyScores!A1:L' + (obWeeklyRows.length + 10), values: obWeeklyRows },
        { range: 'WeeklyScores_PLH!A1:L' + (plhWeeklyRows.length + 10), values: plhWeeklyRows },
        { range: 'WorkOrder_Pohon!A1:AI' + (workOrderRows.length + 15), values: workOrderRows },
        { range: 'TaskLogs_Pohon!A1:U' + (treeLogRows.length + 15), values: treeLogRows },
        ...(adhocRows.length > 1
          ? [{ range: 'PekerjaanTambahan_PLH!A1:M' + (adhocRows.length + 10), values: adhocRows }]
          : []),
        { range: 'DinasRequests!A1:K' + (dinasRows.length + 10), values: dinasRows },
        { range: 'PeerInspections!A1:N' + (peerRows.length + 10), values: peerRows },
      ];

      await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchUpdate`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            valueInputOption: 'USER_ENTERED',
            data: batchData,
          }),
        }
      );

      syncConfig.lastSyncTime = now;
      syncConfig.isGoogleConnected = true;
      syncConfig.syncError = null;
      StorageService.saveSyncConfig(syncConfig);

      return {
        success: true,
        message: 'Berhasil sinkronisasi 2 arah ke Google Sheets (Sheet OB & PLH terpisah).',
        timestamp: now,
      };
    } catch (err: any) {
      return {
        success: false,
        message: `Sinkronisasi: ${err.message || 'Data tersimpan lokal'}.`,
        timestamp: now,
      };
    }
  },

  // Pull full historical data across all months (?all=true) for PDF & historical reports
  pullAllHistoryFromSheets: async (force = false): Promise<SyncResult> => {
    if (!force && Date.now() - lastFullPullTimestamp < 60000) {
      return {
        success: true,
        message: 'Data riwayat lengkap sudah sinkron.',
        timestamp: new Date().toISOString(),
      };
    }
    return GoogleSheetsService.pullFromSheets({ fetchAll: true });
  },

  // Pull latest data from Google Sheets (2-way sync: Pull)
  pullFromSheets: async (options?: { fetchAll?: boolean; limit?: number }): Promise<SyncResult> => {
    const wantsFull = Boolean(options?.fetchAll);
    if (activePullPromise) {
      if (!wantsFull || activePullIsFull) {
        return activePullPromise;
      }
      // Wait for current partial pull to finish, then perform full historical pull
      try {
        await activePullPromise;
      } catch {
        // proceed to full pull
      }
    }

    activePullIsFull = wantsFull;
    activePullPromise = (async (): Promise<SyncResult> => {
      try {
        const token = getCachedAccessToken();
        const syncConfig = StorageService.getSyncConfig();
        const now = new Date().toISOString();

        // 1. Try Apps Script Web App if configured
        if (syncConfig.webAppUrl && syncConfig.webAppUrl.startsWith('http')) {
          try {
            const sep = syncConfig.webAppUrl.includes('?') ? '&' : '?';
            const queryParams = wantsFull
              ? 'all=true&action=getAllFull'
              : `limit=${options?.limit ?? 400}`;
            const pullUrl = `${syncConfig.webAppUrl}${sep}${queryParams}`;
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), wantsFull ? 45000 : 25000);
            const response = await fetch(pullUrl, { signal: controller.signal });
            clearTimeout(timeoutId);
            const resJson = await response.json();
            if (resJson.success && resJson.data) {
              const rUsers = resJson.data.users;
              // Merge OB and PLH sheets if separated
              const rTasks = [
                ...(resJson.data.masterTasks || []),
                ...(resJson.data.masterTasks_plh || []),
              ];
              const rLogs = [
                ...(resJson.data.taskLogs || []),
                ...(resJson.data.taskLogs_plh || []),
              ];
              const rJobs = [
                ...(resJson.data.jobBareng || []),
                ...(resJson.data.jobBareng_plh || []),
              ];
              const rWeekly = [
                ...(resJson.data.weeklyScores || []),
                ...(resJson.data.weeklyScores_plh || []),
              ];
              const rDinas = resJson.data.dinasRequests;
              const rPeer = resJson.data.peerInspections;
              const rWorkOrders = resJson.data.workOrderPohon;
              const rTreeLogs = resJson.data.taskLogs_pohon;
              const rAdhocPlh = resJson.data.adhocTasks_plh;

          if (rUsers && rUsers.length > 0) {
            const isRole = (val: string) => ['admin', 'kordinator', 'user', 'staff', 'operator', 'supervisor'].includes(val);
            const parsedUsers: User[] = rUsers
              .filter((row: any[]) => row && row.length > 0 && (row[1] || row[0]) && String(row[0]).toLowerCase() !== 'id')
              .map((row: any[], i: number) => {
                const col2 = String(row[2] || '').trim();
                const col3 = String(row[3] || '').trim();
                const col4 = String(row[4] || '').trim().toLowerCase();
                const col3Lower = col3.toLowerCase();

                let isStandardLayout = true;
                if (isRole(col3Lower) && !isRole(col4)) {
                  isStandardLayout = false; // Legacy layout: col 3 is role, col 2 is name
                }

                const username = String(row[1] || `user_${i}`).trim();
                const password = isStandardLayout
                  ? (col2 || 'password123')
                  : (String(row[7] || col2 || 'password123').trim());
                const name = isStandardLayout
                  ? (col3 || username || 'Staff FM')
                  : (col2 || username || 'Staff FM');
                const role = isStandardLayout
                  ? col4 || 'user'
                  : col3Lower || 'user';
                const unit = isStandardLayout
                  ? String(row[5] || 'TK').trim()
                  : String(row[4] || 'TK').trim();
                const status = isStandardLayout
                  ? String(row[6] || 'Aktif').trim()
                  : String(row[5] || 'Aktif').trim();
                const phone = isStandardLayout
                  ? String(row[7] || '').trim()
                  : String(row[6] || '').trim();

                const rawDivision = isStandardLayout && row[8] ? String(row[8]).trim().toUpperCase() : '';
                let division: 'OB' | 'PLH' = (rawDivision === 'PLH' || rawDivision === 'OB')
                  ? rawDivision
                  : 'OB';

                const combinedStr = `${username} ${name} ${unit || ''} ${row[0] || ''}`.toLowerCase();
                if (
                  division === 'OB' && (
                    combinedStr.includes('plh') ||
                    combinedStr.includes('pos 1') ||
                    combinedStr.includes('pos1') ||
                    combinedStr.includes('pos 2') ||
                    combinedStr.includes('pos2') ||
                    combinedStr.includes('syahril') ||
                    combinedStr.includes('komala') ||
                    combinedStr.includes('andi') ||
                    combinedStr.includes('junaedi') ||
                    combinedStr.includes('dedi') ||
                    combinedStr.includes('radilah') ||
                    combinedStr.includes('rahmat') ||
                    combinedStr.includes('minifarm') ||
                    combinedStr.includes('kolam')
                  )
                ) {
                  division = 'PLH';
                }

                let assignedArea = isStandardLayout && row[9] ? String(row[9]).trim() : undefined;
                if (division === 'PLH') {
                  const uLower = (unit || '').toLowerCase();
                  if (unit && uLower !== 'semua unit' && uLower !== 'semua' && uLower !== 'tk') {
                    assignedArea = normalizePlhArea(unit);
                  } else if (!assignedArea) {
                    if (combinedStr.includes('syahril')) assignedArea = 'Area Pos 2';
                    else if (combinedStr.includes('komala') || combinedStr.includes('andi')) assignedArea = 'Area Khaldun';
                    else if (combinedStr.includes('junaedi') || combinedStr.includes('dedi')) assignedArea = 'Area Ex Minifarm';
                    else if (combinedStr.includes('radilah')) assignedArea = 'Area Kolam Renang';
                    else if (combinedStr.includes('rahmat')) assignedArea = 'Area Pos 1';
                  }
                }

                const normalizedRole = (role === 'admin' || role === 'kordinator' || role === 'kepala_unit')
                  ? role
                  : (role === 'kepala unit' || username.startsWith('kepala.') || (row[0] && String(row[0]).startsWith('u-ku-')) ? 'kepala_unit' : 'user');

                return {
                  id: row[0] || `u-sheet-${i}`,
                  username,
                  password: password || 'password123',
                  name,
                  role: normalizedRole as any,
                  unit: unit as any,
                  status: (status.toLowerCase() === 'nonaktif' ? 'Nonaktif' : 'Aktif') as any,
                  phone,
                  division,
                  assignedArea,
                };
              });
            if (parsedUsers.length > 0) {
              StorageService.saveUsers(parsedUsers);
            }
          }

          if (rTasks !== undefined) {
            const parsedTasks: MasterTask[] = (rTasks || [])
              .filter((row: any[]) => row && row.length > 1 && String(row[1] || '').trim().length > 0)
              .map((row: any[], i: number) => {
                const rawId = String(row[0] || '').trim();
                const rawTitle = String(row[1] || 'Tugas Kebersihan').trim();
                const rawUnit = String(row[2] || 'Semua Unit').trim();
                const rawCategory = String(row[3] || 'Harian').trim();
                const rawTiming = String(row[4] || '').trim().toLowerCase();
                const rawInstructions = String(row[5] || '');
                const isJobBareng = rawCategory.toLowerCase().includes('job bareng') || rawInstructions.toLowerCase().includes('job bareng');

                // Normalize timingType: Priority to Task ID, then TimingType column, then Title
                let timingType: 'pre_readiness' | 'clock_out' | 'anytime' = 'anytime';
                const lowerId = rawId.toLowerCase();
                const lowerTitle = rawTitle.toLowerCase();
                const lowerTiming = rawTiming.toLowerCase();

                if (isJobBareng) {
                  timingType = 'anytime';
                } else if (
                  lowerId.includes('clock') ||
                  lowerId.includes('co-') ||
                  lowerId.includes('-co') ||
                  lowerTiming.includes('clock') ||
                  lowerTiming.includes('out') ||
                  lowerTiming.includes('sore') ||
                  lowerTiming.includes('penutupan') ||
                  lowerTitle.includes('clock out') ||
                  lowerTitle.includes('clock-out') ||
                  lowerTitle.includes('penutupan') ||
                  lowerTitle.includes('sore')
                ) {
                  timingType = 'clock_out';
                } else if (
                  lowerId.includes('pre') ||
                  lowerId.includes('pr-') ||
                  lowerId.includes('-pr') ||
                  lowerTiming.includes('pre') ||
                  lowerTiming.includes('pagi') ||
                  lowerTiming.includes('readiness') ||
                  lowerTitle.includes('pre-readiness') ||
                  lowerTitle.includes('pre readiness') ||
                  lowerTitle.includes('pagi')
                ) {
                  timingType = 'pre_readiness';
                } else {
                  timingType = 'anytime';
                }

                // Normalize category
                const lowerCat = rawCategory.toLowerCase();
                let category: 'Harian' | 'Mingguan' | 'Bulanan' | 'Job Bareng' = 'Harian';
                if (isJobBareng) {
                  category = 'Job Bareng';
                } else if (
                  lowerCat.includes('minggu') ||
                  lowerCat.includes('pekan') ||
                  lowerCat.includes('weekly') ||
                  lowerId.includes('wk-') ||
                  lowerId.includes('-wk')
                ) {
                  category = 'Mingguan';
                } else if (
                  lowerCat.includes('bulan') ||
                  lowerCat.includes('monthly') ||
                  lowerId.includes('mo-') ||
                  lowerId.includes('-mo')
                ) {
                  category = 'Bulanan';
                }

                const inactiveWords = ['nonaktif', 'false', '0', 'tidak', 'off', 'inactive'];
                const isActive = !inactiveWords.includes(String(row[7] || '').trim().toLowerCase());
                const rawAssignee = String(row[9] || '').trim();
                const standardPhotoUrl = String(row[10] || '').trim();
                const rawDivision = row[11] ? String(row[11]).trim().toUpperCase() : '';
                const taskDivision: 'OB' | 'PLH' = (rawDivision === 'PLH' || rawDivision === 'OB')
                  ? rawDivision
                  : (rawTitle.toLowerCase().includes('plh') || rawInstructions.toLowerCase().includes('plh') ? 'PLH' : 'OB');

                const fallbackId = timingType === 'pre_readiness' 
                  ? `mt-pr-${String(i + 1).padStart(2, '0')}` 
                  : timingType === 'clock_out' 
                  ? `mt-co-${String(i + 1).padStart(2, '0')}` 
                  : `mt-at-${String(i + 1).padStart(2, '0')}`;

                return {
                  id: rawId || fallbackId,
                  title: rawTitle,
                  unit: (isJobBareng ? 'Semua Unit' : (rawUnit || 'Semua Unit')) as UnitType,
                  category,
                  timingType: isJobBareng ? 'anytime' : timingType,
                  instructions: parseInstructionSteps(rawInstructions),
                  photoRequired: String(row[6] || '').toUpperCase() === 'YA',
                  isActive,
                  area: String(row[8] || 'Area Unit').trim(),
                  assignee: rawAssignee || 'Semua Petugas',
                  standardPhotoUrl: standardPhotoUrl || undefined,
                  division: taskDivision,
                };
              });
            if (parsedTasks.length > 0) {
              StorageService.mergeMasterTasks(parsedTasks);
            }
          }

          if (rLogs !== undefined) {
            const masterTasks = StorageService.getMasterTasks();
            const taskById = new Map<string, MasterTask>();
            const taskByTitle = new Map<string, MasterTask>();
            const taskByTitleAndTiming = new Map<string, MasterTask>();

            for (const t of masterTasks) {
              if (t.id) taskById.set(t.id.toLowerCase(), t);
              if (t.title) {
                const lt = t.title.trim().toLowerCase();
                taskByTitle.set(lt, t);
                taskByTitleAndTiming.set(`${lt}::${t.timingType}`, t);
              }
            }

            const allUsersList = StorageService.getUsers();
            const usersById = new Map<string, User>();
            const usersByName = new Map<string, User>();
            for (const u of allUsersList) {
              if (u.id) usersById.set(u.id, u);
              if (u.name) usersByName.set(u.name.trim().toLowerCase(), u);
            }

            const parsedLogs: TaskLog[] = (rLogs || [])
              .filter((row: any[]) => row && row.length > 0 && row[0])
              .map((row: any[], i: number) => {
                const rawTaskVal = String(row[6] || '').trim();
                let resolvedTaskId = '';
                let resolvedTaskTitle = rawTaskVal;

                // 1. If stored in format "[mt-xxx] Title"
                const idPrefixMatch = rawTaskVal.match(/^\[([^\]]+)\]\s*(.*)$/);
                if (idPrefixMatch) {
                  resolvedTaskId = idPrefixMatch[1].trim();
                  resolvedTaskTitle = idPrefixMatch[2].trim() || rawTaskVal;
                }

                // 2. High performance O(1) indexed matching
                if (resolvedTaskId) {
                  const directMatch = taskById.get(resolvedTaskId.toLowerCase());
                  if (directMatch) {
                    resolvedTaskId = directMatch.id;
                    resolvedTaskTitle = directMatch.title || resolvedTaskTitle;
                  }
                } else {
                  const directIdMatch = taskById.get(rawTaskVal.toLowerCase());
                  if (directIdMatch) {
                    resolvedTaskId = directIdMatch.id;
                    resolvedTaskTitle = directIdMatch.title;
                  } else {
                    const logTiming = String(row[8] || '').toLowerCase();
                    const matchedTask = (logTiming && logTiming !== 'anytime')
                      ? taskByTitleAndTiming.get(`${resolvedTaskTitle.trim().toLowerCase()}::${logTiming}`)
                      : taskByTitle.get(resolvedTaskTitle.trim().toLowerCase());

                    if (matchedTask) {
                      resolvedTaskId = matchedTask.id;
                      resolvedTaskTitle = matchedTask.title;
                    } else {
                      resolvedTaskId = rawTaskVal;
                    }
                  }
                }

                // Robust date parsing using dateHelper
                const parsedDate = normalizeDateString(row[2]) || normalizeDateString(row[1]) || getJakartaDateString();

                const hasLateReportCol = row.length >= 20;
                const isLateVal = String(row[10] || '').toUpperCase() === 'YA' || String(row[9] || '').toLowerCase() === 'terlambat';
                const lateReason = row[11] || undefined;
                const lateReportStatus = hasLateReportCol ? String(row[12] || '') : (isLateVal ? (lateReason ? 'SUDAH LAPOR ALASAN' : 'BELUM LAPOR ALASAN') : 'TEPAT WAKTU');
                const photoUrl = hasLateReportCol ? row[13] : row[12];
                const notes = hasLateReportCol ? row[14] : row[13];
                const kordinatorScore = hasLateReportCol ? row[15] : row[14];
                const kordinatorNotes = hasLateReportCol ? row[16] : row[15];
                const peerInspectorName = hasLateReportCol ? row[17] : row[16];
                const peerScore = hasLateReportCol ? row[18] : row[17];
                const peerNotes = hasLateReportCol ? row[19] : row[18];

                let resolvedDivision: 'OB' | 'PLH' = 'OB';
                const rawDivCol = String(row[20] || row[row.length - 1] || '').trim().toUpperCase();
                if (rawDivCol === 'PLH' || rawDivCol === 'OB') {
                  resolvedDivision = rawDivCol;
                } else {
                  const matchedUser =
                    (row[3] ? usersById.get(String(row[3])) : undefined) ||
                    (row[4] ? usersByName.get(String(row[4]).trim().toLowerCase()) : undefined);
                  if (matchedUser && matchedUser.division) {
                    resolvedDivision = matchedUser.division;
                  } else if (String(row[4] || '').toUpperCase().includes('PLH') || String(resolvedTaskTitle || '').toUpperCase().includes('PLH')) {
                    resolvedDivision = 'PLH';
                  }
                }

                return {
                  id: row[0] || `tl-${i}`,
                  timestamp: row[1] || now,
                  date: parsedDate,
                  userId: row[3] || '',
                  userName: row[4] || '',
                  userRole: 'staff' as UserRole,
                  unit: row[5] || 'TK',
                  taskId: resolvedTaskId,
                  taskTitle: resolvedTaskTitle,
                  category: (row[7] || 'Harian') as any,
                  timingType: (row[8] || 'anytime') as any,
                  status: (row[9] || 'Selesai') as any,
                  isLate: isLateVal,
                  lateReason: lateReason || undefined,
                  lateReported: lateReportStatus === 'SUDAH LAPOR ALASAN',
                  photoUrl: photoUrl || undefined,
                  notes: notes || undefined,
                  kordinatorScore: kordinatorScore && !isNaN(Number(kordinatorScore)) ? Number(kordinatorScore) : undefined,
                  kordinatorNotes: kordinatorNotes || undefined,
                  peerInspectorName: peerInspectorName || undefined,
                  peerScore: peerScore && !isNaN(Number(peerScore)) ? Number(peerScore) : undefined,
                  peerNotes: peerNotes || undefined,
                  division: resolvedDivision,
                };
              });

            // 2-way sync with local data preservation
            parsedLogs.sort((a, b) => {
              const dateA = a.date || a.timestamp || '';
              const dateB = b.date || b.timestamp || '';
              return dateB.localeCompare(dateA);
            });

            const mergedLogsAfterPull = StorageService.mergeTaskLogs(parsedLogs);
            StorageService.syncAdhocFromTaskLogs(mergedLogsAfterPull);
          }

          if (rAdhocPlh !== undefined && Array.isArray(rAdhocPlh)) {
            const parsedAdhoc: AdhocDailyTask[] = rAdhocPlh
              .filter((row: any[]) => row && row.length > 0 && row[0] && String(row[0]).toUpperCase() !== 'ID')
              .map((row: any[], i: number) => {
                const rawPhoto = row[9] ? String(row[9]).trim() : '';
                const isHttp = rawPhoto.startsWith('http://') || rawPhoto.startsWith('https://');
                return {
                  id: String(row[0] || `adhoc-sheet-${i}`),
                  date: normalizeDateString(row[1]) || normalizeDateString(row[12]) || getJakartaDateString(),
                  userId: String(row[2] || ''),
                  userName: String(row[3] || ''),
                  division: (String(row[4] || 'PLH').toUpperCase() === 'OB' ? 'OB' : 'PLH') as any,
                  area: String(row[5] || 'Area Lingkungan'),
                  title: String(row[6] || 'Pekerjaan Tambahan PLH'),
                  notes: String(row[7] || ''),
                  estimatedMinutes: Number(row[8]) || 30,
                  photoUrl: rawPhoto || undefined,
                  drivePhotoUrl: isHttp ? rawPhoto : undefined,
                  status: (String(row[10] || '').toLowerCase().includes('sedang') ? 'Sedang Dikerjakan' : 'Selesai') as any,
                  completedAt: row[11] ? String(row[11]) : undefined,
                  createdAt: row[12] ? String(row[12]) : now,
                };
              });
            if (parsedAdhoc.length > 0) {
              StorageService.mergeAdhocDailyTasks(parsedAdhoc);
            }
          }

          if (rJobs !== undefined) {
            const parsedJobs: JobBareng[] = (rJobs || [])
              .filter((row: any[]) => row && row.length > 0 && row[0])
              .map((row: any[], i: number) => {
                const participantsRaw = row[7] ? String(row[7]).split(',').map((s) => s.trim()).filter(Boolean) : [];
                const completedRaw = row[8] ? String(row[8]).split(',').map((s) => s.trim()).filter(Boolean) : [];
                const assignmentType = (row[10] && String(row[10]).toLowerCase() === 'specific') ? 'specific' : 'all';
                const assignedRaw = row[11] ? String(row[11]).split(',').map((s) => s.trim()).filter(Boolean) : undefined;
                const rawDivision = row[12] ? String(row[12]).trim().toUpperCase() : '';
                const jobDivision: 'OB' | 'PLH' = (rawDivision === 'PLH' || rawDivision === 'OB')
                  ? rawDivision
                  : (String(row[1] || '').toUpperCase().includes('PLH') ? 'PLH' : 'OB');

                return {
                  id: row[0] || `jb-${i}`,
                  title: row[1] || 'Job Bareng',
                  description: row[2] || '',
                  date: normalizeDateString(row[3]) || getJakartaDateString(),
                  targetUnit: row[4] || 'Semua Unit',
                  targetArea: row[5] || 'Area Terkait',
                  status: (row[6] || 'Aktif') as any,
                  assignmentType,
                  assignedUserIds: assignedRaw,
                  assignedUserNames: assignedRaw,
                  participantIds: participantsRaw,
                  participantNames: participantsRaw,
                  completedUserIds: completedRaw,
                  completedUserNames: completedRaw,
                  createdBy: row[9] || 'system',
                  createdByName: 'Kordinator',
                  createdAt: row[9] || now,
                  division: jobDivision,
                };
              });
            StorageService.mergeJobBareng(parsedJobs);
          }

          if (rDinas !== undefined) {
            const parsedDinas: DinasRequest[] = (rDinas || [])
              .filter((row: any[]) => row && row.length > 0 && row[0])
              .map((row: any[], i: number) => ({
                id: row[0] || `dr-${i}`,
                date: normalizeDateString(row[1]) || getJakartaDateString(),
                userId: row[2] || '',
                userName: row[3] || '',
                unit: row[4] || 'TK',
                reason: row[5] || '',
                destination: row[6] || '',
                status: (row[7] || 'Pending') as any,
                approvedByName: row[8] || undefined,
                approvedAt: row[9] || undefined,
                createdAt: row[10] || now,
              }));
            StorageService.mergeDinasRequests(parsedDinas);
          }

          if (rPeer !== undefined) {
            const parsedPeer: PeerInspection[] = (rPeer || [])
              .filter((row: any[]) => row && row.length > 0 && row[0])
              .map((row: any[], i: number) => {
                let checklist: { label: string; passed: boolean }[] = [];
                try {
                  if (row[12] && typeof row[12] === 'string' && row[12].trim().startsWith('[')) {
                    checklist = JSON.parse(row[12]);
                  }
                } catch (e) {
                  checklist = [];
                }
                return {
                  id: row[0] || `pi-${i}`,
                  date: normalizeDateString(row[1]) || getJakartaDateString(),
                  inspectorId: row[2] || '',
                  inspectorName: row[3] || '',
                  inspectorRole: 'user',
                  inspectorUnit: row[4] || 'TK',
                  targetUserId: row[5] || '',
                  targetUserName: row[6] || '',
                  targetUnit: row[7] || 'TK',
                  area: row[8] || '',
                  status: (row[9] || 'Sesuai Standar Kebersihan') as any,
                  notes: row[10] || '',
                  photoUrl: row[11] || undefined,
                  checklistItems: checklist,
                  timestamp: row[13] || row[11] || now,
                };
              });
            StorageService.mergePeerInspections(parsedPeer);
          }

          if (rWeekly !== undefined) {
            const parsedWeekly: WeeklyScore[] = (rWeekly || [])
              .filter((row: any[]) => row && row.length > 0 && row[0])
              .map((row: any[], i: number) => {
                let categoryScores: Record<string, number> = {};
                try {
                  if (row[9] && typeof row[9] === 'string' && row[9].trim().startsWith('{')) {
                    categoryScores = JSON.parse(row[9]);
                  }
                } catch (e) {
                  categoryScores = {};
                }
                const hasCategoryJson = Object.keys(categoryScores).length > 0;
                const notes = hasCategoryJson ? (row[10] || '') : (row[9] || '');
                const timestamp = hasCategoryJson ? (row[11] || now) : (row[10] || now);
                const scoreVal = Number(row[7]) || 4;
                const evaluatorRole = row[12] || 'kordinator';
                const kordinatorScore = row[13] ? Number(row[13]) : undefined;
                const kepalaUnitScore = row[14] ? Number(row[14]) : undefined;
                const kepalaUnitName = row[15] || undefined;
                const kepalaUnitNotes = row[16] || undefined;
                const accumulatedScore = row[17]
                  ? Number(row[17])
                  : kordinatorScore && kepalaUnitScore
                  ? Number(((kordinatorScore + kepalaUnitScore) / 2).toFixed(2))
                  : undefined;

                return {
                  id: row[0] || `ws-${i}`,
                  userId: row[1] || '',
                  userName: row[2] || '',
                  unit: (row[3] || 'TK') as UnitType,
                  kordinatorId: row[8] ? `u-kord-${row[8]}` : 'u-kordinator',
                  saturdayDate: row[4] || '',
                  weekNumber: isNaN(Number(row[4])) ? 1 : Number(row[4]),
                  year: isNaN(Number(row[5])) ? new Date().getFullYear() : Number(row[5]),
                  dateRange: row[6] || row[4] || '',
                  score: accumulatedScore ?? scoreVal,
                  kordinatorName: row[8] || '',
                  categoryScores,
                  notes,
                  timestamp,
                  evaluatorRole: evaluatorRole as any,
                  kordinatorScore,
                  kepalaUnitScore,
                  kepalaUnitName,
                  kepalaUnitNotes,
                  accumulatedScore,
                };
              });
            StorageService.mergeWeeklyScores(parsedWeekly);
          }

          // Parse TaskLogs_Pohon if present from Web App response
          const parsedTreeLogsByTreeId = new Map<string, any[]>();
          if (rTreeLogs && rTreeLogs.length > 0) {
            rTreeLogs
              .filter((row: any[]) => row && row.length > 0 && row[0] && row[0] !== 'LogID')
              .forEach((row: any[]) => {
                const treeId = row[1];
                if (!treeId) return;
                const logItem = {
                  id: row[0],
                  treeId: row[1],
                  treeName: row[2] || '',
                  area: row[3] || '',
                  date: normalizeDateString(row[4]) || getJakartaDateString(),
                  time: row[5] || '08:00 WIB',
                  inspectorId: row[6] || '',
                  inspectorName: row[7] || '',
                  condition: row[8] || 'Normal / Sehat',
                  checkStatus: row[9] || 'Sudah Dicek Aman',
                  treatmentStatus: row[10] || undefined,
                  treatmentNeeded: row[11] || undefined,
                  handledByName: row[12] || undefined,
                  handledAt: row[13] || undefined,
                  treatmentReport: row[14] || undefined,
                  notes: row[15] || undefined,
                  photoBeforeUrl: row[18] || row[16] || undefined,
                  photoAfterUrl: row[19] || row[17] || undefined,
                  drivePhotoBeforeUrl: row[18] || (row[16] && row[16].startsWith('http') ? row[16] : undefined),
                  drivePhotoAfterUrl: row[19] || (row[17] && row[17].startsWith('http') ? row[17] : undefined),
                  timestamp: row[20] || new Date().toISOString(),
                };
                if (!parsedTreeLogsByTreeId.has(treeId)) {
                  parsedTreeLogsByTreeId.set(treeId, []);
                }
                parsedTreeLogsByTreeId.get(treeId)!.push(logItem);
              });
          }

          if (rWorkOrders && rWorkOrders.length > 0) {
            const parsedWorkOrders: TreeWorkOrder[] = rWorkOrders
              .filter((row: any[]) => row && row.length > 0 && row[0] && row[0] !== 'ID')
              .map((row: any[], i: number) => {
                const treeId = row[0] || `two-${i}`;
                let history: any[] = [];
                try {
                  if (row[31] && typeof row[31] === 'string' && row[31].trim().startsWith('[')) {
                    const parsedJson = JSON.parse(row[31]);
                    if (Array.isArray(parsedJson)) {
                      history = parsedJson.map((h: any) => ({
                        ...h,
                        date: normalizeDateString(h?.date || h?.timestamp) || h?.date || '',
                      }));
                    }
                  }
                } catch (e) {
                  history = [];
                }

                // If TaskLogs_Pohon has inspection logs for this tree, merge all of them!
                if (parsedTreeLogsByTreeId.has(treeId)) {
                  const sheetLogs = parsedTreeLogsByTreeId.get(treeId)!;
                  const existingIds = new Set(history.map((h) => h.id));
                  sheetLogs.forEach((sl) => {
                    if (!existingIds.has(sl.id)) {
                      history.push(sl);
                      existingIds.add(sl.id);
                    }
                  });
                }

                // Sort history newest first using safe parser (supports WIB & DD/MM/YYYY)
                history.sort(
                  (a, b) =>
                    parseSafeTimestamp(b.timestamp || b.date, b.time) -
                    parseSafeTimestamp(a.timestamp || a.date, a.time)
                );
                const latestLog = history.length > 0 ? history[0] : null;

                const beforePhoto = row[29] || row[13] || (latestLog ? (latestLog.drivePhotoBeforeUrl || latestLog.photoBeforeUrl) : undefined);
                const afterPhoto = row[30] || row[14] || (latestLog ? (latestLog.drivePhotoAfterUrl || latestLog.photoAfterUrl) : undefined);

                return {
                  id: treeId,
                  date: normalizeDateString(row[1]) || getJakartaDateString(),
                  area: row[2] || 'Area Pos 1',
                  treeName: row[3] || 'Pohon Trembesi',
                  condition: (latestLog ? latestLog.condition : row[4] || 'Normal / Sehat') as any,
                  treatmentNeeded: row[5] || 'Penjarangan Kanopi Rimbun',
                  handlerType: (row[6] || 'Internal PLH') as any,
                  vendorName: row[7] || undefined,
                  vendorCost: Number(row[8]) || undefined,
                  scheduledWeek: row[9] || undefined,
                  urgency: (row[10] || 'Sedang') as any,
                  status: (row[11] || 'Selesai') as any,
                  notes: row[12] || undefined,
                  photoBeforeUrl: beforePhoto,
                  photoAfterUrl: afterPhoto,
                  reportedBy: row[15] || undefined,
                  reportedByName: row[16] || undefined,
                  lastCheckedDate: latestLog ? latestLog.date : row[17] || undefined,
                  lastCheckedTime: latestLog ? latestLog.time : row[18] || undefined,
                  lastCheckedByName: latestLog ? latestLog.inspectorName : row[19] || undefined,
                  checkStatusToday: (latestLog ? latestLog.checkStatus : (row[20] || 'Belum Dicek')) as any,
                  inspectionNotes: latestLog ? latestLog.notes : row[21] || undefined,
                  completedAt: row[22] || undefined,
                  completedByName: row[23] || undefined,
                  createdAt: row[24] || now,
                  treatmentStatus: (row[25] || (row[11] === 'Selesai' ? 'Sudah Ditangani' : row[11] === 'Perlu Penanganan' ? 'Belum Ditangani' : 'Tidak Perlu Penanganan')) as any,
                  handledByName: row[26] || undefined,
                  handledAt: row[27] || undefined,
                  treatmentReport: row[28] || undefined,
                  drivePhotoBeforeUrl: row[29] || (beforePhoto && beforePhoto.startsWith('http') ? beforePhoto : undefined),
                  drivePhotoAfterUrl: row[30] || (afterPhoto && afterPhoto.startsWith('http') ? afterPhoto : undefined),
                  inspectionHistory: history.length > 0 ? history : undefined,
                  standardPhotoUrl: row[32] || undefined,
                  standardPhotoAngleGuide: row[33] || undefined,
                  standardInstructions: row[34] ? String(row[34]).split(' | ').filter(Boolean) : undefined,
                };
              });
            StorageService.mergeTreeWorkOrders(parsedWorkOrders);
          } else {
            // Jika Google Sheet belum ada data pohon atau koneksi kosong, amankan pohon lokal dan kirim balik ke Google Sheet
            const localTrees = StorageService.getTreeWorkOrders();
            if (localTrees && localTrees.length > 0) {
              GoogleSheetsService.saveTreeWorkOrdersToSheets(localTrees).catch(console.warn);
            }
          }

          syncConfig.lastSyncTime = now;
          syncConfig.isGoogleConnected = true;
          StorageService.saveSyncConfig(syncConfig);
          if (wantsFull) {
            lastFullPullTimestamp = Date.now();
          }

          return {
            success: true,
            message: 'Data berhasil dimuat dari Google Sheets via Apps Script (Sheet OB & PLH terpisah)!',
            timestamp: now,
          };
        }
      } catch (err) {
        console.warn('Pull via webAppUrl error, trying API:', err);
      }
    }

    if (!token) {
      return {
        success: true,
        message: 'Menggunakan data lokal terkini.',
        timestamp: now,
      };
    }

    try {
      const ranges = [
        'Users!A2:J',             // 0
        'MasterTask!A2:L',        // 1
        'MasterTask_PLH!A2:L',    // 2
        'TaskLogs!A2:U',          // 3
        'TaskLogs_PLH!A2:U',      // 4
        'JobBareng!A2:M',         // 5
        'JobBareng_PLH!A2:M',     // 6
        'DinasRequests!A2:K',     // 7
        'PeerInspections!A2:N',   // 8
        'WeeklyScores!A2:L',      // 9
        'WeeklyScores_PLH!A2:L',  // 10
        'WorkOrder_Pohon!A2:AI',  // 11
        'TaskLogs_Pohon!A2:U',    // 12
        'PekerjaanTambahan_PLH!A2:M', // 13
      ];
      const query = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');

      const res = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchGet?${query}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (!res.ok) {
        throw new Error(`Google Sheets fetch error: ${res.statusText}`);
      }

      const data = await res.json();
      const valueRanges = data.valueRanges || [];

      // 0. Parse Users if present
      if (valueRanges[0]?.values?.length > 0) {
        const isRole = (val: string) => ['admin', 'kordinator', 'user', 'staff', 'operator', 'supervisor'].includes(val);
        const remoteUsers: User[] = valueRanges[0].values
          .filter((row: any[]) => row && row.length > 0 && (row[1] || row[0]) && String(row[0]).toLowerCase() !== 'id')
          .map((row: any[], i: number) => {
            const col2 = String(row[2] || '').trim();
            const col3 = String(row[3] || '').trim();
            const col4 = String(row[4] || '').trim().toLowerCase();
            const col3Lower = col3.toLowerCase();

            let isStandardLayout = true;
            if (isRole(col3Lower) && !isRole(col4)) {
              isStandardLayout = false; // Legacy layout: col 3 is role, col 2 is name
            }

            const username = String(row[1] || `user_${i}`).trim();
            const password = isStandardLayout
              ? (col2 || 'password123')
              : (String(row[7] || col2 || 'password123').trim());
            const name = isStandardLayout
              ? (col3 || username || 'Staff FM')
              : (col2 || username || 'Staff FM');
            const role = isStandardLayout
              ? col4 || 'user'
              : col3Lower || 'user';
            const unit = isStandardLayout
              ? String(row[5] || 'TK').trim()
              : String(row[4] || 'TK').trim();
            const status = isStandardLayout
              ? String(row[6] || 'Aktif').trim()
              : String(row[5] || 'Aktif').trim();
            const phone = isStandardLayout
              ? String(row[7] || '').trim()
              : String(row[6] || '').trim();

            const rawDivision = isStandardLayout && row[8] ? String(row[8]).trim().toUpperCase() : '';
            let division: 'OB' | 'PLH' = (rawDivision === 'PLH' || rawDivision === 'OB')
              ? rawDivision
              : 'OB';

            const combinedStr = `${username} ${name}`.toLowerCase();
            if (
              division === 'OB' && (
                combinedStr.includes('plh') ||
                combinedStr.includes('syahril') ||
                combinedStr.includes('komala') ||
                combinedStr.includes('junaedi') ||
                combinedStr.includes('radilah') ||
                combinedStr.includes('rahmat')
              )
            ) {
              division = 'PLH';
            }

            let assignedArea = isStandardLayout && row[9] ? String(row[9]).trim() : undefined;
            if (division === 'PLH') {
              const uLower = (unit || '').toLowerCase();
              if (unit && uLower !== 'semua unit' && uLower !== 'semua' && uLower !== 'tk') {
                assignedArea = normalizePlhArea(unit);
              } else if (!assignedArea) {
                if (combinedStr.includes('syahril')) assignedArea = 'Area Pos 2';
                else if (combinedStr.includes('komala') || combinedStr.includes('andi')) assignedArea = 'Area Khaldun';
                else if (combinedStr.includes('junaedi') || combinedStr.includes('dedi')) assignedArea = 'Area Ex Minifarm';
                else if (combinedStr.includes('radilah')) assignedArea = 'Area Kolam Renang';
                else if (combinedStr.includes('rahmat')) assignedArea = 'Area Pos 1';
              }
            }

            const normalizedRole = (role === 'admin' || role === 'kordinator' || role === 'kepala_unit')
              ? role
              : (role === 'kepala unit' || username.startsWith('kepala.') || (row[0] && String(row[0]).startsWith('u-ku-')) ? 'kepala_unit' : 'user');

            return {
              id: row[0] || `u-sheet-${i}`,
              username,
              password: password || 'password123',
              name,
              role: normalizedRole as any,
              unit: unit as any,
              status: (status.toLowerCase() === 'nonaktif' ? 'Nonaktif' : 'Aktif') as any,
              phone,
              division,
              assignedArea,
            };
          });
        if (remoteUsers.length > 0) {
          StorageService.saveUsers(remoteUsers);
        }
      }

      // 1. Parse MasterTasks if present (Combine MasterTask and MasterTask_PLH)
      const combinedTaskRows = [
        ...(valueRanges[1]?.values || []),
        ...(valueRanges[2]?.values || []),
      ];
      if (combinedTaskRows.length > 0) {
        const remoteTasks: MasterTask[] = combinedTaskRows
          .filter((row: any[]) => row && row.length > 1 && String(row[1] || '').trim().length > 0)
          .map((row: any[], i: number) => {
            const rawId = String(row[0] || '').trim();
            const rawTitle = String(row[1] || 'Tugas Kebersihan').trim();
            const rawUnit = String(row[2] || 'Semua Unit').trim();
            const rawCategory = String(row[3] || 'Harian').trim();
            const rawTiming = String(row[4] || '').trim().toLowerCase();
            const rawInstructions = String(row[5] || '');
            const isJobBareng = rawCategory.toLowerCase().includes('job bareng') || rawInstructions.toLowerCase().includes('job bareng');

            // Normalize timingType: Priority to Task ID, then TimingType column, then Title
            let timingType: 'pre_readiness' | 'clock_out' | 'anytime' = 'anytime';
            const lowerId = rawId.toLowerCase();
            const lowerTitle = rawTitle.toLowerCase();
            const lowerTiming = rawTiming.toLowerCase();

            if (isJobBareng) {
              timingType = 'anytime';
            } else if (
              lowerId.includes('clock') ||
              lowerId.includes('co-') ||
              lowerId.includes('-co') ||
              lowerTiming.includes('clock') ||
              lowerTiming.includes('out') ||
              lowerTiming.includes('sore') ||
              lowerTiming.includes('penutupan') ||
              lowerTitle.includes('clock out') ||
              lowerTitle.includes('clock-out') ||
              lowerTitle.includes('penutupan') ||
              lowerTitle.includes('sore')
            ) {
              timingType = 'clock_out';
            } else if (
              lowerId.includes('pre') ||
              lowerId.includes('pr-') ||
              lowerId.includes('-pr') ||
              lowerTiming.includes('pre') ||
              lowerTiming.includes('pagi') ||
              lowerTiming.includes('readiness') ||
              lowerTitle.includes('pre-readiness') ||
              lowerTitle.includes('pre readiness') ||
              lowerTitle.includes('pagi')
            ) {
              timingType = 'pre_readiness';
            } else {
              timingType = 'anytime';
            }

            // Normalize category
            let category: 'Harian' | 'Mingguan' | 'Bulanan' | 'Job Bareng' = 'Harian';
            if (isJobBareng) {
              category = 'Job Bareng';
            } else if (rawCategory.toLowerCase().includes('mingguan') || lowerId.includes('wk-') || lowerId.includes('-wk')) {
              category = 'Mingguan';
            } else if (rawCategory.toLowerCase().includes('bulanan') || lowerId.includes('mo-') || lowerId.includes('-mo')) {
              category = 'Bulanan';
            }

            const inactiveWords = ['nonaktif', 'false', '0', 'tidak', 'off', 'inactive'];
            const isActive = !inactiveWords.includes(String(row[7] || '').trim().toLowerCase());
            const rawAssignee = String(row[9] || '').trim();
            const standardPhotoUrl = String(row[10] || '').trim();
            const rawDivision = row[11] ? String(row[11]).trim().toUpperCase() : '';
            const taskDivision: 'OB' | 'PLH' = (rawDivision === 'PLH' || rawDivision === 'OB')
              ? rawDivision
              : (rawTitle.toLowerCase().includes('plh') || rawInstructions.toLowerCase().includes('plh') ? 'PLH' : 'OB');

            const fallbackId = timingType === 'pre_readiness' 
              ? `mt-pr-${String(i + 1).padStart(2, '0')}` 
              : timingType === 'clock_out' 
              ? `mt-co-${String(i + 1).padStart(2, '0')}` 
              : `mt-at-${String(i + 1).padStart(2, '0')}`;

            return {
              id: rawId || fallbackId,
              title: rawTitle,
              unit: (isJobBareng ? 'Semua Unit' : (rawUnit || 'Semua Unit')) as UnitType,
              category,
              timingType: isJobBareng ? 'anytime' : timingType,
              instructions: parseInstructionSteps(rawInstructions),
              photoRequired: String(row[6] || '').toUpperCase() === 'YA',
              isActive,
              area: String(row[8] || 'Area Unit').trim(),
              assignee: rawAssignee || 'Semua Petugas',
              standardPhotoUrl: standardPhotoUrl || undefined,
              division: taskDivision,
            };
          });
        if (remoteTasks.length > 0) {
          StorageService.mergeMasterTasks(remoteTasks);
        }
      }

      // 2. Parse TaskLogs if present (Combine TaskLogs and TaskLogs_PLH)
      const combinedLogRows = [
        ...(valueRanges[3]?.values || []),
        ...(valueRanges[4]?.values || []),
      ];
      if (combinedLogRows.length > 0) {
        const masterTasks = StorageService.getMasterTasks();
        const taskById = new Map<string, MasterTask>();
        const taskByTitle = new Map<string, MasterTask>();
        const taskByTitleAndTiming = new Map<string, MasterTask>();

        for (const t of masterTasks) {
          if (t.id) taskById.set(t.id.toLowerCase(), t);
          if (t.title) {
            const lt = t.title.trim().toLowerCase();
            taskByTitle.set(lt, t);
            taskByTitleAndTiming.set(`${lt}::${t.timingType}`, t);
          }
        }

        const parsedLogs: TaskLog[] = combinedLogRows
          .filter((row: any[]) => row && row.length > 0 && row[0])
          .map((row: any[], i: number) => {
            const rawTaskVal = String(row[6] || '').trim();
            let resolvedTaskId = '';
            let resolvedTaskTitle = rawTaskVal;

            // 1. If stored in format "[mt-xxx] Title"
            const idPrefixMatch = rawTaskVal.match(/^\[([^\]]+)\]\s*(.*)$/);
            if (idPrefixMatch) {
              resolvedTaskId = idPrefixMatch[1].trim();
              resolvedTaskTitle = idPrefixMatch[2].trim() || rawTaskVal;
            }

            // 2. Fast O(1) indexed matching
            if (resolvedTaskId) {
              const directMatch = taskById.get(resolvedTaskId.toLowerCase());
              if (directMatch) {
                resolvedTaskId = directMatch.id;
                resolvedTaskTitle = directMatch.title || resolvedTaskTitle;
              }
            } else {
              const directIdMatch = taskById.get(rawTaskVal.toLowerCase());
              if (directIdMatch) {
                resolvedTaskId = directIdMatch.id;
                resolvedTaskTitle = directIdMatch.title;
              } else {
                const logTiming = String(row[8] || '').toLowerCase();
                const matchedTask = (logTiming && logTiming !== 'anytime')
                  ? taskByTitleAndTiming.get(`${resolvedTaskTitle.trim().toLowerCase()}::${logTiming}`)
                  : taskByTitle.get(resolvedTaskTitle.trim().toLowerCase());

                if (matchedTask) {
                  resolvedTaskId = matchedTask.id;
                  resolvedTaskTitle = matchedTask.title;
                } else {
                  resolvedTaskId = rawTaskVal;
                }
              }
            }

            const hasLateReportCol = row.length >= 20;
            const isLateVal = String(row[10] || '').toUpperCase() === 'YA' || String(row[9] || '').toLowerCase() === 'terlambat';
            const lateReason = row[11] || undefined;
            const photoUrl = hasLateReportCol ? row[13] : row[12];
            const notes = hasLateReportCol ? row[14] : row[13];
            const kordinatorScore = hasLateReportCol ? row[15] : row[14];
            const kordinatorNotes = hasLateReportCol ? row[16] : row[15];
            const peerInspectorName = hasLateReportCol ? row[17] : row[16];
            const peerStatus = hasLateReportCol ? row[18] : row[17];
            const peerNotes = hasLateReportCol ? row[19] : row[18];

            let resolvedDivision: 'OB' | 'PLH' = 'OB';
            const rawDivCol = String(row[20] || row[row.length - 1] || '').trim().toUpperCase();
            if (rawDivCol === 'PLH' || rawDivCol === 'OB') {
              resolvedDivision = rawDivCol;
            } else {
              const matchedUser = StorageService.getUsers().find((u) => u.id === row[3] || u.name === row[4]);
              if (matchedUser && matchedUser.division) {
                resolvedDivision = matchedUser.division;
              } else if (String(row[4] || '').toUpperCase().includes('PLH') || String(resolvedTaskTitle || '').toUpperCase().includes('PLH')) {
                resolvedDivision = 'PLH';
              }
            }

            return {
              id: row[0] || `tl-sheet-${i}`,
              timestamp: row[1] || now,
              date: normalizeDateString(row[2]) || normalizeDateString(row[1]) || getJakartaDateString(),
              userId: row[3] || '',
              userName: row[4] || '',
              userRole: 'staff' as UserRole,
              unit: row[5] || 'TK',
              taskId: resolvedTaskId,
              taskTitle: resolvedTaskTitle,
              category: (row[7] || 'Harian') as any,
              timingType: (row[8] || 'anytime') as any,
              status: (row[9] || 'Selesai') as any,
              isLate: isLateVal,
              lateReason,
              photoUrl: photoUrl || undefined,
              notes: notes || undefined,
              kordinatorScore: kordinatorScore ? Number(kordinatorScore) : undefined,
              kordinatorNotes: kordinatorNotes || undefined,
              peerInspectorName: peerInspectorName || undefined,
              peerStatus: peerStatus || undefined,
              peerNotes: peerNotes || undefined,
              division: resolvedDivision,
            };
          });

        parsedLogs.sort((a, b) => {
          const dateA = a.date || a.timestamp || '';
          const dateB = b.date || b.timestamp || '';
          return dateB.localeCompare(dateA);
        });

        const mergedRestLogs = StorageService.mergeTaskLogs(parsedLogs);
        StorageService.syncAdhocFromTaskLogs(mergedRestLogs);
      }

      // 2b. Parse PekerjaanTambahan_PLH if present
      if (valueRanges[13]?.values?.length > 0) {
        const parsedAdhoc: AdhocDailyTask[] = valueRanges[13].values
          .filter((row: any[]) => row && row.length > 0 && row[0] && String(row[0]).toUpperCase() !== 'ID')
          .map((row: any[], i: number) => {
            const rawPhoto = row[9] ? String(row[9]).trim() : '';
            const isHttp = rawPhoto.startsWith('http://') || rawPhoto.startsWith('https://');
            return {
              id: String(row[0] || `adhoc-sheet-${i}`),
              date: normalizeDateString(row[1]) || normalizeDateString(row[12]) || getJakartaDateString(),
              userId: String(row[2] || ''),
              userName: String(row[3] || ''),
              division: (String(row[4] || 'PLH').toUpperCase() === 'OB' ? 'OB' : 'PLH') as any,
              area: String(row[5] || 'Area Lingkungan'),
              title: String(row[6] || 'Pekerjaan Tambahan PLH'),
              notes: String(row[7] || ''),
              estimatedMinutes: Number(row[8]) || 30,
              photoUrl: rawPhoto || undefined,
              drivePhotoUrl: isHttp ? rawPhoto : undefined,
              status: (String(row[10] || '').toLowerCase().includes('sedang') ? 'Sedang Dikerjakan' : 'Selesai') as any,
              completedAt: row[11] ? String(row[11]) : undefined,
              createdAt: row[12] ? String(row[12]) : now,
            };
          });
        if (parsedAdhoc.length > 0) {
          StorageService.mergeAdhocDailyTasks(parsedAdhoc);
        }
      }

      // 3. Parse JobBareng if present (Combine JobBareng and JobBareng_PLH)
      const combinedJobRows = [
        ...(valueRanges[5]?.values || []),
        ...(valueRanges[6]?.values || []),
      ];
      const parsedJobs: JobBareng[] = combinedJobRows
        .filter((row: any[]) => row && row.length > 0 && row[0] && row[0] !== 'ID')
        .map((row: any[], i: number) => {
          const participantsRaw = row[7] ? String(row[7]).split(',').map((s) => s.trim()).filter(Boolean) : [];
          const completedRaw = row[8] ? String(row[8]).split(',').map((s) => s.trim()).filter(Boolean) : [];
          const assignmentType = (row[10] && String(row[10]).toLowerCase() === 'specific') ? 'specific' : 'all';
          const assignedRaw = row[11] ? String(row[11]).split(',').map((s) => s.trim()).filter(Boolean) : undefined;
          const rawDivision = row[12] ? String(row[12]).trim().toUpperCase() : '';
          const jobDivision: 'OB' | 'PLH' = (rawDivision === 'PLH' || rawDivision === 'OB')
            ? rawDivision
            : (String(row[1] || '').toUpperCase().includes('PLH') ? 'PLH' : 'OB');

          return {
            id: row[0] || `jb-${i}`,
            title: row[1] || 'Job Bareng',
            description: row[2] || '',
            date: normalizeDateString(row[3]) || getJakartaDateString(),
            targetUnit: row[4] || 'Semua Unit',
            targetArea: row[5] || 'Area Terkait',
            status: (row[6] || 'Aktif') as any,
            assignmentType,
            assignedUserIds: assignedRaw,
            assignedUserNames: assignedRaw,
            participantIds: participantsRaw,
            participantNames: participantsRaw,
            completedUserIds: completedRaw,
            completedUserNames: completedRaw,
            createdBy: row[9] || 'system',
            createdByName: 'Kordinator',
            createdAt: row[9] || now,
            division: jobDivision,
          };
        });

      StorageService.mergeJobBareng(parsedJobs);

      // 4. Parse DinasRequests if present
      if (valueRanges[7]?.values?.length > 0) {
        const parsedDinas: DinasRequest[] = valueRanges[7].values
          .filter((row: any[]) => row && row.length > 0 && row[0])
          .map((row: any[], i: number) => ({
            id: row[0] || `dr-${i}`,
            date: normalizeDateString(row[1]) || getJakartaDateString(),
            userId: row[2] || '',
            userName: row[3] || '',
            unit: row[4] || 'TK',
            reason: row[5] || '',
            destination: row[6] || '',
            status: (row[7] || 'Pending') as any,
            approvedByName: row[8] || undefined,
            approvedAt: row[9] || undefined,
            createdAt: row[10] || now,
          }));
        StorageService.mergeDinasRequests(parsedDinas);
      }

      // 5. Parse PeerInspections if present
      if (valueRanges[8]?.values?.length > 0) {
        const parsedPeer: PeerInspection[] = valueRanges[8].values
          .filter((row: any[]) => row && row.length > 0 && row[0])
          .map((row: any[], i: number) => {
            let checklist: { label: string; passed: boolean }[] = [];
            try {
              if (row[12] && typeof row[12] === 'string' && row[12].trim().startsWith('[')) {
                checklist = JSON.parse(row[12]);
              }
            } catch (e) {
              checklist = [];
            }
            return {
              id: row[0] || `pi-${i}`,
              date: normalizeDateString(row[1]) || getJakartaDateString(),
              inspectorId: row[2] || '',
              inspectorName: row[3] || '',
              inspectorRole: 'user',
              inspectorUnit: row[4] || 'TK',
              targetUserId: row[5] || '',
              targetUserName: row[6] || '',
              targetUnit: row[7] || 'TK',
              area: row[8] || '',
              status: (row[9] || 'Sesuai Standar Kebersihan') as any,
              notes: row[10] || '',
              photoUrl: row[11] || undefined,
              checklistItems: checklist,
              timestamp: row[13] || now,
            };
          });
        StorageService.savePeerInspections(parsedPeer);
      }

      // 6. Parse WeeklyScores if present (Combine WeeklyScores and WeeklyScores_PLH)
      const combinedWeeklyRows = [
        ...(valueRanges[9]?.values || []),
        ...(valueRanges[10]?.values || []),
      ];
      if (combinedWeeklyRows.length > 0) {
        const parsedScores: WeeklyScore[] = combinedWeeklyRows
          .filter((row: any[]) => row && row.length > 0 && row[0])
          .map((row: any[], i: number) => {
            let categoryScores = {};
            try {
              if (row[9] && typeof row[9] === 'string' && row[9].trim().startsWith('{')) {
                categoryScores = JSON.parse(row[9]);
              }
            } catch (e) {
              categoryScores = {};
            }
            const scoreVal = Number(row[7]) || 4.0;
            const evaluatorRole = row[12] || 'kordinator';
            const kordinatorScore = row[13] ? Number(row[13]) : undefined;
            const kepalaUnitScore = row[14] ? Number(row[14]) : undefined;
            const kepalaUnitName = row[15] || undefined;
            const kepalaUnitNotes = row[16] || undefined;
            const accumulatedScore = row[17]
              ? Number(row[17])
              : kordinatorScore && kepalaUnitScore
              ? Number(((kordinatorScore + kepalaUnitScore) / 2).toFixed(2))
              : undefined;

            return {
              id: row[0] || `ws-${i}`,
              userId: row[1] || '',
              userName: row[2] || '',
              unit: (row[3] || 'TK') as UnitType,
              kordinatorId: row[8] ? `u-kord-${row[8]}` : 'u-kordinator',
              weekNumber: 1,
              year: Number(row[5]) || new Date().getFullYear(),
              dateRange: row[6] || '',
              saturdayDate: row[4] || '',
              score: accumulatedScore ?? scoreVal,
              kordinatorName: row[8] || '',
              categoryScores,
              notes: row[10] || '',
              timestamp: row[11] || now,
              evaluatorRole: evaluatorRole as any,
              kordinatorScore,
              kepalaUnitScore,
              kepalaUnitName,
              kepalaUnitNotes,
              accumulatedScore,
            };
          });
        StorageService.mergeWeeklyScores(parsedScores);
      }

      // 7. Parse TaskLogs_Pohon if present (Log Riwayat Pengecekan Pohon Terpisah)
      const parsedTreeLogsByTreeId = new Map<string, any[]>();
      if (valueRanges[12]?.values?.length > 0) {
        valueRanges[12].values
          .filter((row: any[]) => row && row.length > 0 && row[0] && row[0] !== 'LogID')
          .forEach((row: any[]) => {
            const treeId = row[1];
            if (!treeId) return;
            const logItem = {
              id: row[0],
              treeId: row[1],
              treeName: row[2] || '',
              area: row[3] || '',
              date: normalizeDateString(row[4]) || getJakartaDateString(),
              time: row[5] || '08:00 WIB',
              inspectorId: row[6] || '',
              inspectorName: row[7] || '',
              condition: row[8] || 'Normal / Sehat',
              checkStatus: row[9] || 'Sudah Dicek Aman',
              treatmentStatus: row[10] || undefined,
              treatmentNeeded: row[11] || undefined,
              handledByName: row[12] || undefined,
              handledAt: row[13] || undefined,
              treatmentReport: row[14] || undefined,
              notes: row[15] || undefined,
              photoBeforeUrl: row[18] || row[16] || undefined,
              photoAfterUrl: row[19] || row[17] || undefined,
              drivePhotoBeforeUrl: row[18] || (row[16] && row[16].startsWith('http') ? row[16] : undefined),
              drivePhotoAfterUrl: row[19] || (row[17] && row[17].startsWith('http') ? row[17] : undefined),
              timestamp: row[20] || new Date().toISOString(),
            };
            if (!parsedTreeLogsByTreeId.has(treeId)) {
              parsedTreeLogsByTreeId.set(treeId, []);
            }
            parsedTreeLogsByTreeId.get(treeId)!.push(logItem);
          });
      }

      // 8. Parse WorkOrder_Pohon if present
      if (valueRanges[11]?.values?.length > 0) {
        const parsedWorkOrders: TreeWorkOrder[] = valueRanges[11].values
          .filter((row: any[]) => row && row.length > 0 && row[0] && row[0] !== 'ID')
          .map((row: any[], i: number) => {
            const treeId = row[0] || `two-${i}`;
            let history: any[] = [];
            try {
              if (row[31] && typeof row[31] === 'string' && row[31].trim().startsWith('[')) {
                const parsedJson = JSON.parse(row[31]);
                if (Array.isArray(parsedJson)) {
                  history = parsedJson.map((h: any) => ({
                    ...h,
                    date: normalizeDateString(h?.date || h?.timestamp) || h?.date || '',
                  }));
                }
              }
            } catch (e) {
              history = [];
            }

            // Jika ada riwayat dari sheet terpisah TaskLogs_Pohon, utamakan atau gabungkan
            if (parsedTreeLogsByTreeId.has(treeId)) {
              const sheetLogs = parsedTreeLogsByTreeId.get(treeId)!;
              const existingIds = new Set(history.map((h) => h.id));
              sheetLogs.forEach((sl) => {
                if (!existingIds.has(sl.id)) {
                  history.push(sl);
                  existingIds.add(sl.id);
                }
              });
            }

            // Urutkan riwayat dari yang terbaru menggunakan parser aman
            history.sort(
              (a, b) =>
                parseSafeTimestamp(b.timestamp || b.date, b.time) -
                parseSafeTimestamp(a.timestamp || a.date, a.time)
            );

            const latestLog = history.length > 0 ? history[0] : null;
            const beforePhoto = row[29] || row[13] || (latestLog ? (latestLog.drivePhotoBeforeUrl || latestLog.photoBeforeUrl) : undefined);
            const afterPhoto = row[30] || row[14] || (latestLog ? (latestLog.drivePhotoAfterUrl || latestLog.photoAfterUrl) : undefined);

            return {
              id: treeId,
              date: normalizeDateString(row[1]) || getJakartaDateString(),
              area: row[2] || 'Area Pos 1',
              treeName: row[3] || 'Pohon Trembesi',
              condition: (latestLog ? latestLog.condition : row[4] || 'Normal / Sehat') as any,
              treatmentNeeded: row[5] || 'Penjarangan Kanopi Rimbun',
              handlerType: (row[6] || 'Internal PLH') as any,
              vendorName: row[7] || undefined,
              vendorCost: Number(row[8]) || undefined,
              scheduledWeek: row[9] || undefined,
              urgency: (row[10] || 'Sedang') as any,
              status: (row[11] || 'Selesai') as any,
              notes: row[12] || undefined,
              photoBeforeUrl: beforePhoto,
              photoAfterUrl: afterPhoto,
              reportedBy: row[15] || undefined,
              reportedByName: row[16] || undefined,
              lastCheckedDate: latestLog ? latestLog.date : row[17] || undefined,
              lastCheckedTime: latestLog ? latestLog.time : row[18] || undefined,
              lastCheckedByName: latestLog ? latestLog.inspectorName : row[19] || undefined,
              checkStatusToday: (latestLog ? latestLog.checkStatus : (row[20] || 'Belum Dicek')) as any,
              inspectionNotes: latestLog ? latestLog.notes : row[21] || undefined,
              completedAt: row[22] || undefined,
              completedByName: row[23] || undefined,
              createdAt: row[24] || now,
              treatmentStatus: (row[25] || (row[11] === 'Selesai' ? 'Sudah Ditangani' : row[11] === 'Perlu Penanganan' ? 'Belum Ditangani' : 'Tidak Perlu Penanganan')) as any,
              handledByName: row[26] || undefined,
              handledAt: row[27] || undefined,
              treatmentReport: row[28] || undefined,
              drivePhotoBeforeUrl: row[29] || (beforePhoto && beforePhoto.startsWith('http') ? beforePhoto : undefined),
              drivePhotoAfterUrl: row[30] || (afterPhoto && afterPhoto.startsWith('http') ? afterPhoto : undefined),
              inspectionHistory: history.length > 0 ? history : undefined,
              standardPhotoUrl: row[32] || undefined,
              standardPhotoAngleGuide: row[33] || undefined,
              standardInstructions: row[34] ? String(row[34]).split(' | ').filter(Boolean) : undefined,
            };
          });
        StorageService.mergeTreeWorkOrders(parsedWorkOrders);
      } else {
        // Jika Google Sheet belum ada data pohon atau koneksi kosong, amankan pohon lokal dan kirim balik ke Google Sheet
        const localTrees = StorageService.getTreeWorkOrders();
        if (localTrees && localTrees.length > 0) {
          GoogleSheetsService.saveTreeWorkOrdersToSheets(localTrees).catch(console.warn);
        }
      }

      syncConfig.lastSyncTime = now;
      syncConfig.isGoogleConnected = true;
      StorageService.saveSyncConfig(syncConfig);
      lastFullPullTimestamp = Date.now();

        return {
          success: true,
          message: 'Data berhasil diperbarui dari Google Sheets Lazuardi GCS.',
          timestamp: now,
        };
      } catch (err: any) {
        return {
          success: true,
          message: 'Menggunakan data lokal aktif.',
          timestamp: now,
        };
      }
    } finally {
      activePullPromise = null;
      activePullIsFull = false;
    }
  })();

  return activePullPromise;
},

  // Setup all sheets automatically via Apps Script or REST API
  setupDatabase: async (): Promise<SyncResult> => {
    const syncConfig = StorageService.getSyncConfig();
    const now = new Date().toISOString();

    if (syncConfig.webAppUrl && syncConfig.webAppUrl.startsWith('http')) {
      try {
        const res = await fetch(`${syncConfig.webAppUrl}?action=setup`, {
          method: 'GET',
        });
        const resJson = await res.json();
        if (resJson && resJson.success) {
          return {
            success: true,
            message: resJson.message || 'Setup database sheet OB & PLH berhasil dibuat secara otomatis!',
            timestamp: now,
          };
        }
      } catch (err: any) {
        console.warn('Apps Script setup call failed:', err);
      }
    }

    // Direct pushAllToSheets as initialization
    try {
      const pushRes = await GoogleSheetsService.pushAllToSheets();
      return {
        success: pushRes.success,
        message: pushRes.message || 'Database lokal & sinkronisasi Google Sheets berhasil dikonfigurasi!',
        timestamp: now,
      };
    } catch (err: any) {
      return {
        success: false,
        message: err.message || 'Gagal menjalankan setup database otomatis.',
        timestamp: now,
      };
    }
  },
};

export const googleSheetsService = GoogleSheetsService;
