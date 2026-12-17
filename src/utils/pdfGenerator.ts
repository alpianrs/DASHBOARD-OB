import {
  TreeWorkOrder,
  TreeInspectionRecord,
  JobBareng,
  DivisionType,
  DEFAULT_PLH_AREA_STAFF,
  TaskLog,
  MasterTask,
  User,
  WeeklyScore,
  PeerInspection,
  DinasRequest,
  AdhocDailyTask,
  EVALUATION_CATEGORIES,
  PLH_EVALUATION_CATEGORIES,
} from '../types';
import { formatJakartaDisplayDate, getJakartaDateString, getMonthStartAndEnd, isJakartaWeekend, normalizeDateString } from './dateHelper';
import { getMondayOfWeek, getSundayOfWeek } from './masjidRolling';
import { formatGoogleDriveImageUrl, getGoogleDriveViewLink, extractGoogleDriveFileId } from './driveHelper';
import { StorageService, isTaskAssignedToUser } from '../services/storage';

const escapeHtml = (val?: string | number | null): string => {
  if (val === undefined || val === null) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

/**
 * Utility Sanitasi Nama Staf PLH Resmi (mencegah munculnya nama dummy / demo akun)
 */
export const sanitizePlhStaffName = (name?: string, area?: string): string => {
  if (!name) return '';
  const lower = name.toLowerCase();
  const dummy = [
    'kusnadi',
    'slamet',
    'bambang',
    'surya wijaya',
    'ahmad fauzi',
    'petugas kolam',
  ];
  if (dummy.some((d) => lower.includes(d))) {
    if (area && DEFAULT_PLH_AREA_STAFF[area] && !dummy.some((d) => DEFAULT_PLH_AREA_STAFF[area].name.toLowerCase().includes(d))) {
      return DEFAULT_PLH_AREA_STAFF[area].name;
    }
    return 'Rahmat Hidayat (Kord PLH)';
  }
  return name;
};

/**
 * Helper terpadu untuk mengecek apakah pohon sedang dalam status butuh/proses penanganan
 */
export const isTreeUnderTreatment = (
  order: Partial<Pick<TreeWorkOrder, 'status' | 'treatmentStatus' | 'checkStatusToday'>>
): boolean => {
  return (
    (order.status === 'Perlu Penanganan' ||
      order.status === 'Sedang Dikerjakan' ||
      order.status === 'Dijadwalkan' ||
      order.treatmentStatus === 'Belum Ditangani' ||
      order.treatmentStatus === 'Sedang Ditangani' ||
      order.checkStatusToday === 'Perlu Penanganan') &&
    order.status !== 'Selesai' &&
    order.treatmentStatus !== 'Sudah Ditangani'
  );
};

/**
 * Label resmi status penanganan pohon: selalu mencantumkan Vendor atau Tim PLH (tanpa "Belum Dikerjakan")
 */
export const getTreeHandlingStatusLabel = (
  order: Partial<Pick<TreeWorkOrder, 'handlerType' | 'vendorName' | 'isLargeTreatment' | 'status' | 'treatmentStatus'>>
): string => {
  const isVendor = order.handlerType === 'Vendor Luar' || order.isLargeTreatment === true;
  const isHandling = order.treatmentStatus === 'Sedang Ditangani' || order.status === 'Sedang Dikerjakan';
  const target = isVendor
    ? order.vendorName?.trim()
      ? `Vendor (${order.vendorName.trim()})`
      : 'Vendor'
    : 'Tim PLH';
  return isHandling ? `Sedang Ditangani oleh ${target}` : `Perlu Penanganan oleh ${target}`;
};

/**
 * Utility Generator PDF & Printable Work Order resmi Lazuardi GCS Facility Management
 * Mendukung format cetak resmi (A4, Kop Surat Yayasan, Foto Before-After, QR Code Stamp, Tanda Tangan)
 */

const getLazuardiLetterhead = (divisionText: string, docTitle: string, docNumber: string) => `
  <div style="border-bottom: 3px double #0f172a; padding-bottom: 12px; margin-bottom: 20px; display: flex; align-items: center; justify-content: space-between;">
    <div style="display: flex; align-items: center; gap: 16px;">
      <div style="width: 65px; height: 65px; border-radius: 12px; background: linear-gradient(135deg, #047857, #065f46); color: #ffffff; display: flex; align-items: center; justify-content: center; font-family: sans-serif; font-weight: 900; font-size: 24px; letter-spacing: -1px; box-shadow: 0 2px 4px rgba(0,0,0,0.15);">
        LZ
      </div>
      <div>
        <h1 style="font-size: 16px; font-weight: 800; color: #0f172a; margin: 0; text-transform: uppercase; letter-spacing: 0.5px;">
          YAYASAN LAZUARDI HAYATI - GLOBAL COMPASSIONATE SCHOOL
        </h1>
        <h2 style="font-size: 13px; font-weight: 700; color: #047857; margin: 2px 0 0 0; text-transform: uppercase;">
          FACILITY MANAGEMENT (FM)
        </h2>
        <p style="font-size: 10px; color: #64748b; margin: 3px 0 0 0; line-height: 1.3;">
          Sekolah Lazuardi GCS • Griya Cinere I Jl. Garuda Ujung No.35, Cinere, Kec. Limo, Kota Depok, Jawa Barat 16515 • Hotline FM: (021) 753-4888 • Divisi: <strong>${divisionText}</strong>
        </p>
      </div>
    </div>
    <div style="text-align: right; border-left: 2px solid #e2e8f0; padding-left: 14px;">
      <div style="font-size: 9px; text-transform: uppercase; color: #64748b; font-weight: 700;">No. Dokumen:</div>
      <div style="font-size: 11px; font-weight: 800; color: #0f172a; font-family: monospace;">${docNumber}</div>
      <div style="font-size: 9px; color: #047857; font-weight: 700; margin-top: 3px;">STATUS: VERIFIED</div>
    </div>
  </div>
  <div style="text-align: center; margin-bottom: 18px;">
    <h3 style="font-size: 15px; font-weight: 800; color: #0f172a; margin: 0; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 1px solid #cbd5e1; display: inline-block; padding-bottom: 3px;">
      ${docTitle}
    </h3>
  </div>
`;

const getPrintStyles = () => `
  <style>
    @page {
      size: A4;
      margin: 15mm 12mm 15mm 12mm;
    }
    @media print {
      body {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .no-print {
        display: none !important;
      }
      .page-break {
        page-break-before: always;
      }
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #1e293b;
      background-color: #ffffff;
      margin: 0;
      padding: 20px;
      font-size: 11px;
      line-height: 1.5;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 15px;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 7px 10px;
      text-align: left;
      font-size: 10.5px;
    }
    th {
      background-color: #f1f5f9;
      color: #0f172a;
      font-weight: 700;
    }
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
    }
    .badge-urgent { background-color: #fee2e2; color: #991b1b; border: 1px solid #f87171; }
    .badge-medium { background-color: #fef3c7; color: #92400e; border: 1px solid #fcd34d; }
    .badge-low { background-color: #ecfdf5; color: #065f46; border: 1px solid #6ee7b7; }
    .badge-completed { background-color: #dbeafe; color: #1e40af; border: 1px solid #93c5fd; }
    .badge-vendor { background-color: #ffedd5; color: #9a3412; border: 1px solid #fdba74; }
    .badge-internal { background-color: #f0fdf4; color: #166534; border: 1px solid #86efac; }
    .meta-box {
      background-color: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 10px 14px;
      margin-bottom: 15px;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px 20px;
    }
    .meta-item {
      display: flex;
      justify-content: space-between;
      border-bottom: 1px dashed #e2e8f0;
      padding-bottom: 3px;
    }
    .meta-label {
      color: #64748b;
      font-weight: 600;
      font-size: 10px;
    }
    .meta-value {
      font-weight: 700;
      color: #0f172a;
    }
    .signature-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 16px;
      margin-top: 30px;
      text-align: center;
    }
    .signature-box {
      border-top: 1px solid #94a3b8;
      padding-top: 6px;
      margin-top: 55px;
      font-size: 10px;
      color: #0f172a;
    }
  </style>
`;

/**
 * Kotak Penjelasan Resmi Status Penanganan PLH: "Selesai" vs "Perlu Tindakan / Penanganan"
 */
export const getPlhStatusExplanationBlock = () => `
  <div style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px 14px; margin: 16px 0 16px 0; page-break-inside: avoid;">
    <div style="font-size: 10px; font-weight: 800; color: #0f172a; text-transform: uppercase; margin-bottom: 8px; display: flex; align-items: center; justify-content: space-between;">
      <div style="display: flex; align-items: center; gap: 6px;">
        <span style="background: #047857; color: #ffffff; padding: 2px 7px; border-radius: 4px; font-size: 8.5px; font-weight: 900;">PANDUAN STATUS PERIODE</span>
        <span>KLASIFIKASI SIKLUS STATUS PENANGANAN POHON (DIVISI PLH):</span>
      </div>
      <span style="font-size: 8px; color: #64748b; font-weight: 600;">Siklus Multi-Status Berkala</span>
    </div>
    <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; font-size: 9px; line-height: 1.4;">
      <div style="background: #ffffff; border: 1px solid #fed7aa; border-left: 3.5px solid #f97316; border-radius: 6px; padding: 7px 9px;">
        <div style="font-weight: 800; color: #c2410c; font-size: 8.5px; margin-bottom: 3px;">
          ⚠️ 1. BEFORE PENANGANAN
        </div>
        <div style="color: #475569; font-size: 8px;">
          <strong>Status: Perlu Penanganan.</strong> Temuan kendala fisik di lapangan (dahan lapuk, kanopi rimbun, hama, miring) yang memerlukan tindakan treatment segera.
        </div>
      </div>
      <div style="background: #ffffff; border: 1px solid #bae6fd; border-left: 3.5px solid #0284c7; border-radius: 6px; padding: 7px 9px;">
        <div style="font-weight: 800; color: #0369a1; font-size: 8.5px; margin-bottom: 3px;">
          ✅ 2. AFTER PENANGANAN
        </div>
        <div style="color: #475569; font-size: 8px;">
          <strong>Status: Selesai Ditangani.</strong> Tindakan pruning/perapihan/treatment selesai dikerjakan tuntas oleh Internal PLH atau Vendor Luar disertai foto hasil penanganan.
        </div>
      </div>
      <div style="background: #ffffff; border: 1px solid #a7f3d0; border-left: 3.5px solid #059669; border-radius: 6px; padding: 7px 9px;">
        <div style="font-weight: 800; color: #065f46; font-size: 8.5px; margin-bottom: 3px;">
          🌿 3. PERIODE BERIKUTNYA
        </div>
        <div style="color: #475569; font-size: 8px;">
          <strong>Status: Aman & Terawat (Hijau).</strong> Pada inspeksi rutin periode berikutnya, pohon terpantau aman, sehat, dan terawat tanpa ada kendala fisik baru.
        </div>
      </div>
      <div style="background: #ffffff; border: 1px solid #fecdd3; border-left: 3.5px solid #ef4444; border-radius: 6px; padding: 7px 9px;">
        <div style="font-weight: 800; color: #9f1239; font-size: 8.5px; margin-bottom: 3px;">
          🚨 4. SIKLUS LANJUTAN
        </div>
        <div style="color: #475569; font-size: 8px;">
          <strong>Status: Perlu Penanganan Baru.</strong> Jika di kemudian hari timbul temuan baru, tercatat siklus status baru sehingga histori pohon terekam utuh.
        </div>
      </div>
    </div>
  </div>
`;

/**
 * 1. Unduh / Cetak Work Order Pohon Tunggal (Surat Perintah Kerja Resmi)
 */
export const generateTreeWorkOrderPdf = (order: TreeWorkOrder): string => {
  const isVendor = order.handlerType === 'Vendor Luar' || order.isLargeTreatment;
  const urgencyBadge =
    order.urgency === 'Tinggi / Bahaya'
      ? 'badge-urgent'
      : order.urgency === 'Sedang'
      ? 'badge-medium'
      : 'badge-low';

  const docNumber = `WO-PLH-${order.id.toUpperCase()}`;

  return `
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8">
      <title>${docNumber} - Work Order Pohon Lazuardi</title>
      ${getPrintStyles()}
    </head>
    <body>
      ${getLazuardiLetterhead('PLH (PEMELIHARAAN LINGKUNGAN HIDUP)', 'SURAT PERINTAH KERJA & WORK ORDER POHON', docNumber)}

      <div class="meta-box">
        <div class="meta-grid">
          <div class="meta-item">
            <span class="meta-label">ID Work Order:</span>
            <span class="meta-value">${order.id}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Tanggal Pelaporan:</span>
            <span class="meta-value">${formatJakartaDisplayDate(order.date)}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Area Tanggung Jawab:</span>
            <span class="meta-value" style="color: #047857;">${order.area}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Petugas Penanggung Jawab Area:</span>
            <span class="meta-value">${sanitizePlhStaffName(order.assignedStaffName || order.reportedByName, order.area)}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Tingkat Urgensi:</span>
            <span class="badge ${urgencyBadge}">${order.urgency}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Status Penanganan:</span>
            <span class="badge ${isTreeUnderTreatment(order) ? 'badge-medium' : 'badge-completed'}">${isTreeUnderTreatment(order) ? getTreeHandlingStatusLabel(order) : order.status}</span>
          </div>
        </div>
      </div>

      <h4 style="font-size: 11.5px; font-weight: 800; color: #0f172a; margin: 12px 0 6px 0; text-transform: uppercase;">
        A. SPESIFIKASI POHON & DIAGNOSA LINGKUNGAN
      </h4>
      <table>
        <tr>
          <th style="width: 28%;">Nama & Karakteristik Pohon</th>
          <td style="font-weight: 700; font-size: 11px; color: #0f172a;">${order.treeName}</td>
        </tr>
        <tr>
          <th>Kondisi Fisik Pohon</th>
          <td style="font-weight: 700; color: ${order.condition === 'Miring / Rawan Tumbang' ? '#dc2626' : '#0f172a'};">
            ${order.condition}
          </td>
        </tr>
        <tr>
          <th>Tindakan / Treatment Dibutuhkan</th>
          <td style="font-weight: 700; color: #047857;">${order.treatmentNeeded}</td>
        </tr>
        <tr>
          <th>Catatan Khusus Lapangan</th>
          <td style="font-style: italic; color: #475569;">${order.notes || 'Tidak ada catatan khusus tambahan.'}</td>
        </tr>
      </table>

      <h4 style="font-size: 11.5px; font-weight: 800; color: #0f172a; margin: 12px 0 6px 0; text-transform: uppercase;">
        B. PELAKSANA & ANGGARAN PEKERJAAN
      </h4>
      <table>
        <tr>
          <th style="width: 28%;">Klasifikasi Pelaksana</th>
          <td>
            <span class="badge ${isVendor ? 'badge-vendor' : 'badge-internal'}">
              ${order.handlerType} ${isVendor ? '(Treatment Besar)' : ''}
            </span>
          </td>
        </tr>
        ${
          isVendor
            ? `
          <tr>
            <th>Vendor Rekanan Ditunjuk</th>
            <td style="font-weight: 700; color: #9a3412;">${order.vendorName || 'Dalam Proses Penunjukan Vendor'}</td>
          </tr>
          <tr>
            <th>Target Pengerjaan Mingguan</th>
            <td style="font-weight: 700;">${order.scheduledWeek || 'Minggu berjalan'}</td>
          </tr>
          <tr>
            <th>Estimasi Biaya Vendor</th>
            <td style="font-weight: 800; font-size: 12px; color: #0f172a;">
              ${order.vendorCost ? `Rp ${order.vendorCost.toLocaleString('id-ID')}` : 'Estimasi Pengajuan'}
            </td>
          </tr>
        `
            : `
          <tr>
            <th>Tim Pelaksana</th>
            <td style="font-weight: 700;">Internal Tim Divisi PLH Lazuardi (Peralatan Standar FM)</td>
          </tr>
          <tr>
            <th>Target Waktu Selesai</th>
            <td>Pekerjaan rutin harian / mingguan</td>
          </tr>
        `
        }
        ${
          order.completedAt
            ? `
          <tr>
            <th>Waktu Penyelesaian</th>
            <td style="font-weight: 700; color: #047857;">
              Selesai pada ${new Date(order.completedAt).toLocaleString('id-ID')} oleh ${sanitizePlhStaffName(order.completedByName, order.area) || '-'}
            </td>
          </tr>
        `
            : ''
        }
      </table>

      <!-- Standar Acuan Foto & SOP Pemeriksaan -->
      ${
        order.standardPhotoAngleGuide || order.standardPhotoUrl
          ? `
        <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 8px 12px; margin: 10px 0;">
          <div style="font-size: 10px; font-weight: 800; color: #166534; text-transform: uppercase; margin-bottom: 3px;">
            📸 STANDAR & PANDUAN PENGAMBILAN FOTO MONITORING POHON (SOP PLH)
          </div>
          <div style="font-size: 9.5px; color: #14532d; line-height: 1.4;">
            <strong>Sudut & Jarak Pengambilan:</strong> ${order.standardPhotoAngleGuide || 'Foto utuh dari jarak 5–10 meter agar seluruh profil pohon tampak (tajuk atas, batang, dan perakaran bawah).'}<br/>
            <strong>Standar SOP 5 Poin:</strong> 1. Foto Utuh (5-10m) • 2. Kanopi & Dahan Bebas Kabel PLN • 3. Batang Bebas Rayap/Benalu • 4. Daun Sehat Bebas Ulat • 5. Perakaran Stabil & Bersih Serasah.
          </div>
        </div>
      `
          : ''
      }

      <!-- Dokumentasi Foto -->
      ${
        order.photoBeforeUrl || order.photoAfterUrl || order.standardPhotoUrl
          ? `
        <h4 style="font-size: 11.5px; font-weight: 800; color: #0f172a; margin: 12px 0 6px 0; text-transform: uppercase;">
          C. DOKUMENTASI FOTO LAPANGAN
        </h4>
        <div style="display: flex; gap: 10px; margin-bottom: 15px;">
          ${
            order.standardPhotoUrl
              ? `
            <div style="flex: 1; border: 1px solid #cbd5e1; border-radius: 8px; padding: 6px; text-align: center; background-color: #f8fafc;">
              <div style="font-size: 9px; font-weight: 800; color: #166534; margin-bottom: 4px;">FOTO ACUAN STANDAR RESMI</div>
              <img src="${formatGoogleDriveImageUrl(order.standardPhotoUrl)}" style="max-height: 130px; max-width: 100%; object-fit: cover; border-radius: 4px;" alt="Standar Acuan" />
              <div style="font-size: 8px; color: #475569; margin-top: 3px;">Tolok Ukur Sudut Lapangan</div>
            </div>
          `
              : ''
          }
          ${
            order.photoBeforeUrl || order.drivePhotoBeforeUrl
              ? `
            <div style="flex: 1; border: 1px solid #cbd5e1; border-radius: 8px; padding: 6px; text-align: center; background-color: #f8fafc;">
              <div style="font-size: 9px; font-weight: 700; color: #475569; margin-bottom: 4px;">FOTO SEBELUM (KONDISI AWAL)</div>
              <img src="${formatGoogleDriveImageUrl(order.photoBeforeUrl || order.drivePhotoBeforeUrl)}" style="max-height: 130px; max-width: 100%; object-fit: cover; border-radius: 4px;" alt="Before" />
              <a href="${getGoogleDriveViewLink(order.drivePhotoBeforeUrl || order.photoBeforeUrl)}" target="_blank" style="font-size: 8px; color: #0284c7; text-decoration: underline; display: block; margin-top: 4px; word-break: break-all;">🔗 Buka di Drive</a>
            </div>
          `
              : ''
          }
          ${
            order.photoAfterUrl || order.drivePhotoAfterUrl
              ? `
            <div style="flex: 1; border: 1px solid #cbd5e1; border-radius: 8px; padding: 6px; text-align: center; background-color: #f8fafc;">
              <div style="font-size: 9px; font-weight: 700; color: #047857; margin-bottom: 4px;">FOTO SESUDAH PENANGANAN</div>
              <img src="${formatGoogleDriveImageUrl(order.photoAfterUrl || order.drivePhotoAfterUrl)}" style="max-height: 130px; max-width: 100%; object-fit: cover; border-radius: 4px;" alt="After" />
              <a href="${getGoogleDriveViewLink(order.drivePhotoAfterUrl || order.photoAfterUrl)}" target="_blank" style="font-size: 8px; color: #0284c7; text-decoration: underline; display: block; margin-top: 4px; word-break: break-all;">🔗 Buka di Drive</a>
            </div>
          `
              : ''
          }
        </div>
      `
          : ''
      }

      ${getPlhStatusExplanationBlock()}

      <!-- Lembar Tanda Tangan Resmi -->
      <div class="signature-grid">
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">PETUGAS PENANGGUNG JAWAB AREA</div>
          <div class="signature-box">
            <strong>${sanitizePlhStaffName(order.assignedStaffName || order.reportedByName, order.area)}</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Staff PLH</span>
          </div>
        </div>
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">KORDINATOR DIVISI PLH</div>
          <div class="signature-box">
            <strong>Rahmat Hidayat</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Kordinator Divisi PLH</span>
          </div>
        </div>
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">KEPALA BAGIAN FM</div>
          <div class="signature-box">
            <strong>Alpian</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Kepala Bagian Facility Management</span>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;
};

/**
 * 1B. Unduh / Cetak Laporan Riwayat Pengecekan & Penanganan Pohon Lengkap (History Log PDF)
 */
export const generateTreeHistoryReportPdf = (order: TreeWorkOrder): string => {
  const docNumber = `HIST-PLH-${order.id.toUpperCase()}-${getJakartaDateString().replace(/-/g, '')}`;
  const historyList = order.inspectionHistory || [];

  const lastDate = order.lastCheckedDate || order.date;
  let weeklyStatusText = 'Belum pernah dicek';
  let isCeklisAman = false;
  if (isTreeUnderTreatment(order)) {
    weeklyStatusText = `🚨 ${getTreeHandlingStatusLabel(order).toUpperCase()}`;
  } else if (lastDate) {
    const currentMonday = getMondayOfWeek();
    const isThisWeek = lastDate >= currentMonday;
    const isAman =
      order.checkStatusToday === 'Sudah Dicek Aman' ||
      order.checkStatusToday === 'Sudah Dicek' ||
      order.condition === 'Normal / Sehat' ||
      order.status === 'Selesai' ||
      order.treatmentStatus === 'Sudah Ditangani';

    if (isThisWeek && isAman) {
      isCeklisAman = true;
      weeklyStatusText = `✅ SUDAH CEKLIS AMAN (Minggu Ini - Reset Tiap Senin)`;
    } else {
      weeklyStatusText = `⚠️ WAJIB PENGECEKAN MINGGU INI (Reset Tiap Senin)`;
    }
  }

  return `
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8">
      <title>${docNumber} - Riwayat Pengecekan Pohon ${order.treeName}</title>
      ${getPrintStyles()}
    </head>
    <body>
      ${getLazuardiLetterhead('PLH (PEMELIHARAAN LINGKUNGAN HIDUP)', 'LAPORAN RIWAYAT PENGECEKAN & PENANGANAN POHON', docNumber)}

      <!-- Meta Info Box -->
      <div class="meta-box">
        <div class="meta-grid">
          <div class="meta-item">
            <span class="meta-label">Nama / Jenis Pohon:</span>
            <span class="meta-value">${order.treeName}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Wilayah / Area Tanggung Jawab:</span>
            <span class="meta-value">${order.area}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Penanggung Jawab Area:</span>
            <span class="meta-value"><strong>${sanitizePlhStaffName(order.assignedStaffName || order.reportedByName, order.area) || '-'}</strong> (${order.area})</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Status Pengecekan Mingguan:</span>
            <span class="meta-value" style="font-weight: 800; color: ${isCeklisAman ? '#047857' : '#b45309'};">${weeklyStatusText}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Kondisi Fisik Saat Ini:</span>
            <span class="meta-value">${order.condition}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Pengecekan Terakhir:</span>
            <span class="meta-value">${order.lastCheckedDate || order.date} ${order.lastCheckedTime ? `(${order.lastCheckedTime})` : ''} oleh ${sanitizePlhStaffName(order.lastCheckedByName || order.reportedByName, order.area)}</span>
          </div>
        </div>
      </div>

      <!-- Tahapan Siklus Status Periodik Pohon -->
      <div style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 14px; margin-bottom: 14px; page-break-inside: avoid;">
        <div style="font-size: 9.5px; font-weight: 800; color: #0f172a; text-transform: uppercase; margin-bottom: 6px; display: flex; align-items: center; justify-content: space-between;">
          <span>🌿 Tahapan Siklus Status Penanganan & Pengecekan Berkala:</span>
          <span style="font-size: 8px; color: #64748b; font-weight: 600;">Siklus Multi-Status Riwayat</span>
        </div>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px;">
          ${getTreePeriodicStatusStages(order)
            .map(
              (st) => `
            <div style="background-color: ${st.badgeBg}; border: 1px solid ${st.badgeBorder}; border-radius: 6px; padding: 6px 8px;">
              <div style="font-size: 8.5px; font-weight: 800; color: ${st.badgeText};">${st.badgeLabel}</div>
              <div style="font-size: 7.5px; font-weight: 700; color: #334155; margin-top: 2px;">${st.periodLabel}</div>
              ${st.dateText ? `<div style="font-size: 7px; color: #64748b; margin-top: 1px;">📅 ${st.dateText}</div>` : ''}
              <div style="font-size: 7px; color: #475569; margin-top: 2px;">${st.detail}</div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>

      <!-- Dokumentasi Foto Before & After -->
      ${
        order.photoBeforeUrl || order.photoAfterUrl
          ? `
        <h4 style="font-size: 11px; font-weight: 800; color: #0f172a; margin: 14px 0 6px 0; text-transform: uppercase;">
          DOKUMENTASI FOTO KOMPARASI (BEFORE & AFTER PENANGANAN)
        </h4>
        <div style="display: flex; gap: 14px; margin-bottom: 15px;">
          <div style="flex: 1; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px; text-align: center; background-color: #f8fafc;">
            <div style="font-size: 9.5px; font-weight: 800; color: #b45309; margin-bottom: 6px; text-transform: uppercase;">
              📸 FOTO SEBELUM (BEFORE - TEMUAN AWAL)
            </div>
            ${
              order.photoBeforeUrl || order.drivePhotoBeforeUrl
                ? `<img src="${formatGoogleDriveImageUrl(order.photoBeforeUrl || order.drivePhotoBeforeUrl)}" style="max-height: 150px; max-width: 100%; object-fit: cover; border-radius: 6px;" alt="Before" />
                   <a href="${getGoogleDriveViewLink(order.drivePhotoBeforeUrl || order.photoBeforeUrl)}" target="_blank" style="font-size: 8px; color: #0284c7; text-decoration: underline; display: block; margin-top: 4px; word-break: break-all;">🔗 Buka Foto Sebelum di Google Drive</a>`
                : '<div style="height: 100px; display: flex; align-items: center; justify-content: center; font-size: 10px; color: #94a3b8; font-style: italic;">Belum ada foto sebelum</div>'
            }
          </div>
          <div style="flex: 1; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px; text-align: center; background-color: #f8fafc;">
            <div style="font-size: 9.5px; font-weight: 800; color: #047857; margin-bottom: 6px; text-transform: uppercase;">
              📸 FOTO SESUDAH (AFTER - SETELAH PENANGANAN)
            </div>
            ${
              order.photoAfterUrl || order.drivePhotoAfterUrl
                ? `<img src="${formatGoogleDriveImageUrl(order.photoAfterUrl || order.drivePhotoAfterUrl)}" style="max-height: 150px; max-width: 100%; object-fit: cover; border-radius: 6px;" alt="After" />
                   <a href="${getGoogleDriveViewLink(order.drivePhotoAfterUrl || order.photoAfterUrl)}" target="_blank" style="font-size: 8px; color: #0284c7; text-decoration: underline; display: block; margin-top: 4px; word-break: break-all;">🔗 Buka Foto Sesudah di Google Drive</a>`
                : '<div style="height: 100px; display: flex; align-items: center; justify-content: center; font-size: 10px; color: #94a3b8; font-style: italic;">Belum ada foto sesudah penanganan</div>'
            }
          </div>
        </div>
      `
          : ''
      }

      <!-- Laporan Hasil Penanganan Jika Ada -->
      ${
        order.treatmentReport || order.handledByName
          ? `
        <div style="background-color: #ecfdf5; border: 1px solid #6ee7b7; border-radius: 8px; padding: 10px 14px; margin-bottom: 16px;">
          <h5 style="margin: 0 0 4px 0; font-size: 10.5px; font-weight: 800; color: #065f46; text-transform: uppercase;">
            HASIL PELAKSANAAN TINDAKAN / PENANGANAN:
          </h5>
          <div style="font-size: 10px; color: #0f172a; line-height: 1.4;">
            <div><strong>Pelaksana:</strong> ${sanitizePlhStaffName(order.handledByName || order.completedByName, order.area) || '-'} ${order.handledAt ? `• Tanggal: ${order.handledAt}` : ''}</div>
            <div style="margin-top: 3px;"><strong>Laporan Pengerjaan:</strong> ${order.treatmentReport || order.notes || 'Penanganan telah selesai dilaksanakan sesuai SOP.'}</div>
          </div>
        </div>
      `
          : ''
      }

      <!-- Tabel Riwayat Pengecekan Lengkap -->
      <h4 style="font-size: 11px; font-weight: 800; color: #0f172a; margin: 16px 0 6px 0; text-transform: uppercase;">
        LOG RIWAYAT PEMERIKSAAN OLEH TIM PLH (${historyList.length} Catatan Pemeriksaan)
      </h4>
      <table>
        <thead>
          <tr>
            <th style="width: 4%;">No</th>
            <th style="width: 15%;">Waktu Pengecekan</th>
            <th style="width: 16%;">Petugas PLH</th>
            <th style="width: 15%;">Kondisi Fisik</th>
            <th style="width: 14%;">Status Cek</th>
            <th style="width: 36%;">Catatan, Penanganan & Foto Bukti</th>
          </tr>
        </thead>
        <tbody>
          ${
            historyList.length === 0
              ? `<tr><td colspan="6" style="text-align: center; color: #94a3b8; font-style: italic; padding: 12px;">Belum ada riwayat pengecekan tersimpan.</td></tr>`
              : historyList
                  .map(
                    (rec, idx) => `
                <tr>
                  <td style="text-align: center; font-weight: 700;">${idx + 1}</td>
                  <td><strong>${formatJakartaDisplayDate(rec.date)}</strong><br/><span style="font-size: 9px; color: #64748b;">${rec.time}</span></td>
                  <td><strong>${sanitizePlhStaffName(rec.inspectorName, order.area)}</strong></td>
                  <td><span style="font-weight: 600; color: ${rec.condition === 'Normal / Sehat' ? '#047857' : '#b45309'};">${rec.condition}</span></td>
                  <td>
                    <span class="badge ${rec.checkStatus === 'Sudah Dicek Aman' ? 'badge-low' : rec.checkStatus === 'Sudah Ditangani' ? 'badge-completed' : 'badge-urgent'}">
                      ${rec.checkStatus === 'Sudah Dicek Aman' ? '🌿 Aman & Terawat' : rec.checkStatus}
                    </span>
                    ${rec.treatmentStatus ? `<div style="font-size: 8px; color: #64748b; margin-top: 2px;">${rec.treatmentStatus}</div>` : ''}
                  </td>
                  <td>
                    <div style="font-size: 10px; font-weight: 600;">${rec.notes || '-'}</div>
                    ${rec.treatmentReport ? `<div style="font-size: 9px; color: #047857; margin-top: 3px; background-color: #f0fdf4; padding: 4px; border-radius: 4px; border: 1px solid #bbf7d0;"><strong>Tindakan:</strong> ${rec.treatmentReport} (${sanitizePlhStaffName(rec.handledByName, order.area) || '-'})</div>` : ''}
                    ${
                      rec.photoBeforeUrl || rec.photoAfterUrl || rec.drivePhotoBeforeUrl || rec.drivePhotoAfterUrl
                        ? `
                      <div style="display: flex; gap: 8px; margin-top: 6px; flex-wrap: wrap;">
                        ${
                          rec.photoBeforeUrl || rec.drivePhotoBeforeUrl
                            ? `<div style="text-align: center;">
                                 <span style="font-size: 7.5px; color: #b45309; font-weight: bold; display: block;">Before:</span>
                                 <img src="${formatGoogleDriveImageUrl(rec.photoBeforeUrl || rec.drivePhotoBeforeUrl)}" style="height: 52px; width: 72px; object-fit: cover; border-radius: 4px; border: 1px solid #cbd5e1;" alt="Before" />
                                 <a href="${getGoogleDriveViewLink(rec.drivePhotoBeforeUrl || rec.photoBeforeUrl)}" target="_blank" style="font-size: 7px; color: #0284c7; text-decoration: underline; display: block; margin-top: 2px;">Drive</a>
                               </div>`
                            : ''
                        }
                        ${
                          rec.photoAfterUrl || rec.drivePhotoAfterUrl
                            ? `<div style="text-align: center;">
                                 <span style="font-size: 7.5px; color: #047857; font-weight: bold; display: block;">After:</span>
                                 <img src="${formatGoogleDriveImageUrl(rec.photoAfterUrl || rec.drivePhotoAfterUrl)}" style="height: 52px; width: 72px; object-fit: cover; border-radius: 4px; border: 1px solid #cbd5e1;" alt="After" />
                                 <a href="${getGoogleDriveViewLink(rec.drivePhotoAfterUrl || rec.photoAfterUrl)}" target="_blank" style="font-size: 7px; color: #0284c7; text-decoration: underline; display: block; margin-top: 2px;">Drive</a>
                               </div>`
                            : ''
                        }
                      </div>
                    `
                        : ''
                    }
                  </td>
                </tr>
              `
                  )
                  .join('')
          }
        </tbody>
      </table>

      ${getPlhStatusExplanationBlock()}

      <!-- Tanda Tangan -->
      <div class="signature-grid" style="margin-top: 35px;">
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">PETUGAS PENANGGUNG JAWAB AREA</div>
          <div class="signature-box">
            <strong>${sanitizePlhStaffName(order.assignedStaffName || order.reportedByName, order.area)}</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Petugas Area PLH</span>
          </div>
        </div>
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">KORDINATOR DIVISI PLH</div>
          <div class="signature-box">
            <strong>Rahmat Hidayat</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Kordinator Lingkungan Hidup</span>
          </div>
        </div>
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">KEPALA BAGIAN FM</div>
          <div class="signature-box">
            <strong>Alpian</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Kepala Bagian Facility Management</span>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;
};

export interface TreePdfFilterOptions {
  periodType?: 'daily' | 'monthly' | 'weekly' | 'all';
  startMonth?: string; // YYYY-MM
  endMonth?: string;   // YYYY-MM
  startDate?: string;  // YYYY-MM-DD
  endDate?: string;    // YYYY-MM-DD
  weekLabel?: string;
  handlerType?: 'Semua' | 'Internal PLH' | 'Vendor Luar';
  selectedStaffNames?: string[];
}

export interface TreeStatusStage {
  periodLabel: string;
  dateText?: string;
  category: 'before' | 'after_selesai' | 'subsequent_safe' | 'new_action';
  badgeLabel: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  detail: string;
}

/**
 * Menghitung tahapan status periodik per pohon:
 * 1. Before Penanganan: Saat ditemukan masalah (Status: Perlu Penanganan, badge oranye/merah)
 * 2. After Penanganan: Tindakan selesai dilaksanakan (Status: Selesai Ditangani, badge biru/hijau tua)
 * 3. Periode Selanjutnya: Saat pengecekan berikutnya aman & terawat (Status: Aman & Terawat, badge hijau terang)
 * 4. Siklus Lanjutan: Jika di periode berikutnya timbul kendala baru (Status: Perlu Penanganan Baru)
 */
export function getTreePeriodicStatusStages(
  order: TreeWorkOrder,
  filteredHistory?: TreeInspectionRecord[]
): TreeStatusStage[] {
  const stages: TreeStatusStage[] = [];
  const history = filteredHistory || order.inspectionHistory || [];

  const sortedHistory = [...history].sort((a, b) => {
    const da = `${normalizeDateString(a.date || a.timestamp) || a.date || ''} ${a.time || ''}`;
    const db = `${normalizeDateString(b.date || b.timestamp) || b.date || ''} ${b.time || ''}`;
    return da.localeCompare(db);
  });

  const hasTreatmentNeed =
    order.condition !== 'Normal / Sehat' ||
    Boolean(order.treatmentNeeded) ||
    order.status === 'Perlu Penanganan' ||
    order.status === 'Sedang Dikerjakan' ||
    order.treatmentStatus === 'Belum Ditangani' ||
    order.treatmentStatus === 'Sedang Ditangani' ||
    Boolean(order.photoBeforeUrl) ||
    sortedHistory.some((h) => h.checkStatus === 'Perlu Penanganan');

  const isCompletedTreatment =
    order.status === 'Selesai' ||
    order.treatmentStatus === 'Sudah Ditangani' ||
    Boolean(order.photoAfterUrl) ||
    sortedHistory.some((h) => h.checkStatus === 'Sudah Ditangani' || Boolean(h.treatmentReport));

  // 1. Tahap Before Penanganan
  if (hasTreatmentNeed) {
    const beforeLog = sortedHistory.find(
      (h) => h.checkStatus === 'Perlu Penanganan' || (h.condition && h.condition !== 'Normal / Sehat')
    );
    const beforeDate = beforeLog?.date || order.date;
    const handlerText = getTreeHandlingStatusLabel({
      handlerType: beforeLog?.handlerType || order.handlerType,
      vendorName: beforeLog?.vendorName || order.vendorName,
      isLargeTreatment: beforeLog?.isLargeTreatment ?? order.isLargeTreatment,
      status: order.status,
      treatmentStatus: order.treatmentStatus,
    });
    stages.push({
      periodLabel: '1. Before Penanganan',
      dateText: formatJakartaDisplayDate(beforeDate),
      category: 'before',
      badgeLabel: `⚠️ ${handlerText}`,
      badgeBg: '#fff7ed',
      badgeBorder: '#fb923c',
      badgeText: '#c2410c',
      detail: `Temuan: ${beforeLog?.condition || order.condition}`,
    });
  }

  // 2. Tahap After Penanganan (Selesai Ditangani)
  if (isCompletedTreatment) {
    const afterLog = sortedHistory.find(
      (h) => h.checkStatus === 'Sudah Ditangani' || Boolean(h.treatmentReport) || Boolean(h.photoAfterUrl)
    );
    const afterDate =
      afterLog?.handledAt ||
      order.handledAt ||
      order.completedAt ||
      afterLog?.date ||
      order.date;
    stages.push({
      periodLabel: '2. After Penanganan',
      dateText: formatJakartaDisplayDate(afterDate),
      category: 'after_selesai',
      badgeLabel: '✅ Selesai Ditangani',
      badgeBg: '#eff6ff',
      badgeBorder: '#0284c7',
      badgeText: '#0369a1',
      detail: `Hasil: ${afterLog?.treatmentReport || order.treatmentReport || order.treatmentNeeded || 'Tindakan Selesai'}`,
    });
  }

  // 3. Periode Pengecekan Selanjutnya: Aman & Terawat (Badge Hijau)
  const safeLogs = sortedHistory.filter(
    (h) => h.checkStatus === 'Sudah Dicek Aman' || h.condition === 'Normal / Sehat'
  );

  if (safeLogs.length > 0) {
    const latestSafe = safeLogs[safeLogs.length - 1];
    stages.push({
      periodLabel: `3. Periode Selanjutnya (${safeLogs.length}x Cek)`,
      dateText: formatJakartaDisplayDate(latestSafe.date),
      category: 'subsequent_safe',
      badgeLabel: '🌿 Aman & Terawat',
      badgeBg: '#ecfdf5',
      badgeBorder: '#10b981',
      badgeText: '#047857',
      detail: 'Pemeriksaan rutin: Kondisi terpantau aman dan sehat',
    });
  } else if (!hasTreatmentNeed && order.condition === 'Normal / Sehat') {
    stages.push({
      periodLabel: 'Pemeriksaan Rutin Berkala',
      dateText: formatJakartaDisplayDate(order.lastCheckedDate || order.date),
      category: 'subsequent_safe',
      badgeLabel: '🌿 Aman & Terawat',
      badgeBg: '#ecfdf5',
      badgeBorder: '#10b981',
      badgeText: '#047857',
      detail: 'Pemeriksaan rutin: Kondisi terpantau aman dan sehat',
    });
  }

  // 4. Siklus Penanganan Baru (Jika di periode berikutnya timbul temuan baru)
  const hasNewIssue =
    isCompletedTreatment &&
    (order.status === 'Perlu Penanganan' ||
      order.checkStatusToday === 'Perlu Penanganan' ||
      (order.treatmentStatus === 'Belum Ditangani' && order.status !== 'Selesai'));

  if (hasNewIssue) {
    stages.push({
      periodLabel: '4. Siklus Lanjutan',
      dateText: formatJakartaDisplayDate(order.lastCheckedDate || getJakartaDateString()),
      category: 'new_action',
      badgeLabel: '🚨 Perlu Penanganan Baru',
      badgeBg: '#fef2f2',
      badgeBorder: '#ef4444',
      badgeText: '#b91c1c',
      detail: `Temuan baru di periode lanjutan: ${order.condition}`,
    });
  }

  if (stages.length === 0) {
    const isDone = order.status === 'Selesai';
    stages.push({
      periodLabel: 'Status Periode Ini',
      dateText: formatJakartaDisplayDate(order.lastCheckedDate || order.date),
      category: isDone ? 'after_selesai' : 'before',
      badgeLabel: isDone ? '✅ Selesai' : '⚠️ Perlu Penanganan',
      badgeBg: isDone ? '#ecfdf5' : '#fff7ed',
      badgeBorder: isDone ? '#059669' : '#fb923c',
      badgeText: isDone ? '#065f46' : '#c2410c',
      detail: order.condition,
    });
  }

  return stages;
}

/**
 * 2. Unduh / Cetak Laporan Rekapitulasi Pemeliharaan Pohon per Area (Divisi PLH)
 * Mendukung filter periode mingguan/bulanan, multi-select staf PLH, dan tahapan status periodik
 */
export const generateTreeAreaReportPdf = (
  areaName: string,
  orders: TreeWorkOrder[],
  assignedStaffName?: string,
  filterOptions?: TreePdfFilterOptions
): string => {
  const docNumber = `REP-PLH-HIST-${areaName.replace(/\s+/g, '').toUpperCase()}-${getJakartaDateString().replace(/-/g, '')}`;

  const startMonth = filterOptions?.startMonth;
  const endMonth = filterOptions?.endMonth;
  const startDate = filterOptions?.startDate;
  const endDate = filterOptions?.endDate;
  const handlerFilter = filterOptions?.handlerType && filterOptions.handlerType !== 'Semua' ? filterOptions.handlerType : null;
  const selectedStaffNames = filterOptions?.selectedStaffNames && filterOptions.selectedStaffNames.length > 0
    ? filterOptions.selectedStaffNames
    : null;

  // Filter pohon berdasarkan multi-staff jika ada
  // Khusus laporan mingguan: pohon yang perlu penanganan tidak dimasukkan ke laporan mingguan
  let baseOrders = filterOptions?.periodType === 'weekly'
    ? orders.filter((o) => !isTreeUnderTreatment(o))
    : orders;
  if (selectedStaffNames && selectedStaffNames.length > 0) {
    const staffLowerList = selectedStaffNames.map((s) => s.toLowerCase());
    baseOrders = baseOrders.filter((o) => {
      const assigned = (o.assignedStaffName || '').toLowerCase();
      const reported = (o.reportedByName || '').toLowerCase();
      const checked = (o.lastCheckedByName || '').toLowerCase();
      const handled = (o.handledByName || '').toLowerCase();
      return staffLowerList.some(
        (staff) =>
          assigned.includes(staff) ||
          staff.includes(assigned) ||
          reported.includes(staff) ||
          staff.includes(reported) ||
          checked.includes(staff) ||
          staff.includes(checked) ||
          handled.includes(staff) ||
          staff.includes(handled)
      );
    });
  }

  const totalTrees = baseOrders.length;

  // Filter riwayat pemeriksaan & penanganan per pohon
  let totalFilteredHistoryCount = 0;
  let totalInternalCount = 0;
  let totalVendorCount = 0;

  const ordersWithFilteredHistory = baseOrders.map((o) => {
    let history = o.inspectionHistory || [];

    // Jika order belum punya inspectionHistory tapi ada lastCheckedDate / notes, buat fallback record
    if (history.length === 0 && (o.lastCheckedDate || o.notes || o.inspectionNotes)) {
      history = [
        {
          id: `fallback-${o.id}`,
          treeId: o.id,
          date: o.lastCheckedDate || o.date,
          time: o.lastCheckedTime || '08:00 WIB',
          inspectorId: o.reportedBy || 'u-kord-plh',
          inspectorName: o.lastCheckedByName || o.reportedByName || 'Staff PLH',
          condition: o.condition,
          checkStatus: (o.checkStatusToday as any) || (o.status === 'Selesai' ? 'Sudah Ditangani' : 'Sudah Dicek Aman'),
          notes: o.inspectionNotes || o.notes,
          treatmentNeeded: o.treatmentNeeded,
          treatmentStatus: o.treatmentStatus,
          handlerType: o.handlerType,
          handledByName: o.handledByName,
          handledAt: o.handledAt,
          treatmentReport: o.treatmentReport,
          photoBeforeUrl: o.photoBeforeUrl,
          photoAfterUrl: o.photoAfterUrl,
          timestamp: new Date().toISOString(),
        },
      ];
    }

    // Filter mingguan (startDate & endDate)
    if (startDate) {
      history = history.filter((rec) => {
        const d = normalizeDateString(rec.date) || normalizeDateString(rec.timestamp);
        return !d || d >= startDate;
      });
    }
    if (endDate) {
      history = history.filter((rec) => {
        const d = normalizeDateString(rec.date) || normalizeDateString(rec.timestamp);
        return !d || d <= endDate;
      });
    }

    // Filter bulanan (startMonth & endMonth)
    if (startMonth) {
      history = history.filter((rec) => {
        const d = normalizeDateString(rec.date) || normalizeDateString(rec.timestamp);
        const ym = d ? d.substring(0, 7) : '';
        return ym !== '' && ym >= startMonth;
      });
    }

    if (endMonth) {
      history = history.filter((rec) => {
        const d = normalizeDateString(rec.date) || normalizeDateString(rec.timestamp);
        const ym = d ? d.substring(0, 7) : '';
        return ym !== '' && ym <= endMonth;
      });
    }

    if (handlerFilter) {
      history = history.filter((rec) => {
        const recHandler = rec.handlerType || o.handlerType;
        return recHandler === handlerFilter;
      });
    }

    totalFilteredHistoryCount += history.length;
    history.forEach((rec) => {
      const hType = rec.handlerType || o.handlerType;
      if (hType === 'Vendor Luar') totalVendorCount++;
      else totalInternalCount++;
    });

    return {
      ...o,
      filteredHistory: history,
    };
  });

  let periodText = 'Semua Periode Riwayat (All Time)';
  if (filterOptions?.periodType === 'daily' && startDate) {
    periodText = `Harian: ${formatJakartaDisplayDate(startDate)}`;
  } else if (filterOptions?.periodType === 'weekly' || (startDate && endDate)) {
    const sDate = startDate ? formatJakartaDisplayDate(startDate) : 'Awal';
    const eDate = endDate ? formatJakartaDisplayDate(endDate) : 'Sekarang';
    const weekLabel = filterOptions?.weekLabel ? `${filterOptions.weekLabel} • ` : '';
    periodText = `Mingguan: ${weekLabel}${sDate} s/d ${eDate}`;
  } else if (startMonth || endMonth) {
    periodText = `Bulanan: ${startMonth ? `Bulan ${startMonth}` : 'Awal'} s/d ${endMonth ? `Bulan ${endMonth}` : 'Sekarang'}`;
  }

  const staffDisplayText = selectedStaffNames && selectedStaffNames.length > 0
    ? selectedStaffNames.length === 1
      ? selectedStaffNames[0]
      : `${selectedStaffNames.length} Petugas Terpilih (${selectedStaffNames.join(', ')})`
    : assignedStaffName || 'Seluruh Tim Divisi PLH';

  const totalVendorCost = baseOrders.reduce((sum, o) => sum + (o.vendorCost || 0), 0);

  return `
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8">
      <title>Laporan Riwayat Penanganan Pohon - ${areaName}</title>
      ${getPrintStyles()}
    </head>
    <body>
      ${getLazuardiLetterhead('PLH (PEMELIHARAAN LINGKUNGAN HIDUP)', `LAPORAN RIWAYAT & REKAP PENANGANAN POHON: ${areaName.toUpperCase()}`, docNumber)}

      <div class="meta-box">
        <div class="meta-grid">
          <div class="meta-item">
            <span class="meta-label">Nama Wilayah Tanggung Jawab:</span>
            <span class="meta-value" style="color: #047857; font-size: 11.5px; font-weight: 800;">${areaName}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Filter Periode Laporan:</span>
            <span class="meta-value" style="color: #0284c7; font-weight: 700;">${periodText}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Petugas PLH Terpilih:</span>
            <span class="meta-value" style="color: #047857; font-weight: 700;">${staffDisplayText}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Tanggal Cetak Laporan:</span>
            <span class="meta-value">${formatJakartaDisplayDate(getJakartaDateString())}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Total Pohon & Log Riwayat:</span>
            <span class="meta-value">${totalTrees} Pohon (${totalFilteredHistoryCount} Catatan Riwayat)</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Pekerjaan Tim Internal vs Vendor:</span>
            <span class="meta-value">${totalInternalCount} Internal PLH • ${totalVendorCount} Vendor Luar</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Total Estimasi Anggaran Vendor:</span>
            <span class="meta-value" style="color: #0f172a; font-weight: 800;">Rp ${totalVendorCost.toLocaleString('id-ID')}</span>
          </div>
        </div>
      </div>

      <h4 style="font-size: 11px; font-weight: 800; color: #0f172a; margin: 14px 0 8px 0; text-transform: uppercase;">
        DAFTAR INVENTARIS & SELURUH RIWAYAT PENANGANAN POHON - ${areaName.toUpperCase()}
      </h4>

      <table>
        <thead>
          <tr>
            <th style="width: 3.5%;">No</th>
            <th style="width: 20%;">Nama / Jenis Pohon & Lokasi</th>
            <th style="width: 10%;">Kondisi</th>
            <th style="width: 14%;">Tindakan Treatment</th>
            <th style="width: 34.5%;">Riwayat & Bukti Foto Pengecekan</th>
            <th style="width: 18%;">Status per Kategori / Periode</th>
          </tr>
        </thead>
        <tbody>
          ${
            ordersWithFilteredHistory.length === 0
              ? `<tr><td colspan="6" style="text-align: center; color: #94a3b8; padding: 15px;">Belum ada data pohon tercatat di area / filter ini.</td></tr>`
              : ordersWithFilteredHistory
                  .map(
                    (o, idx) => {
                      const stages = getTreePeriodicStatusStages(o, o.filteredHistory);
                      return `
            <tr>
              <td style="text-align: center; font-weight: 700; vertical-align: top;">${idx + 1}</td>
              <td style="vertical-align: top;">
                <div style="font-weight: 800; color: #0f172a; font-size: 10px;">${o.treeName}</div>
                <div style="font-size: 8.5px; color: #047857; font-weight: 700; margin-top: 2px;">Wilayah: ${o.area}</div>
                ${o.notes ? `<div style="font-size: 8px; color: #64748b; font-style: italic; margin-top: 2px;">Info: ${o.notes}</div>` : ''}
              </td>
              <td style="vertical-align: top;">
                <span style="font-weight: 700; font-size: 9.5px; color: ${o.condition === 'Normal / Sehat' ? '#047857' : o.condition === 'Miring / Rawan Tumbang' ? '#dc2626' : '#b45309'};">
                  ${o.condition}
                </span>
              </td>
              <td style="vertical-align: top; font-size: 9px;">
                <div style="font-weight: 700; color: #0f172a;">${o.treatmentNeeded}</div>
                <div style="margin-top: 3px;">
                  <span class="badge ${o.handlerType === 'Vendor Luar' ? 'badge-vendor' : 'badge-internal'}" style="font-size: 8px;">
                    ${o.handlerType}
                  </span>
                </div>
                ${o.vendorCost ? `<div style="font-size: 8px; font-weight: 800; color: #0f172a; margin-top: 2px;">Rp ${o.vendorCost.toLocaleString('id-ID')}</div>` : ''}
              </td>
              <td style="vertical-align: top;">
                ${
                  o.filteredHistory.length === 0
                    ? `<div style="font-size: 8.5px; color: #94a3b8; font-style: italic; padding: 4px 0;">Tidak ada catatan riwayat pada periode ini.</div>`
                    : `<div style="display: flex; flex-direction: column; gap: 5px;">
                        ${o.filteredHistory
                          .map(
                            (rec, recIdx) => `
                          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 3px solid ${rec.checkStatus === 'Sudah Dicek Aman' || rec.checkStatus === 'Sudah Ditangani' ? '#047857' : '#dc2626'}; border-radius: 4px; padding: 4px 6px;">
                            <div style="display: flex; justify-content: space-between; align-items: center; font-size: 8.5px;">
                              <span style="font-weight: 800; color: #0f172a;">${formatJakartaDisplayDate(normalizeDateString(rec.date || rec.timestamp) || rec.date)} ${rec.time ? `• ${rec.time}` : ''}</span>
                              <span class="badge ${rec.checkStatus === 'Sudah Dicek Aman' ? 'badge-low' : rec.checkStatus === 'Sudah Ditangani' ? 'badge-completed' : 'badge-medium'}" style="font-size: 7.5px; padding: 1px 5px;">
                                ${rec.checkStatus === 'Sudah Dicek Aman' ? '🌿 Aman & Terawat' : rec.checkStatus === 'Perlu Penanganan' ? `⚠️ ${getTreeHandlingStatusLabel({ handlerType: rec.handlerType || o.handlerType, vendorName: rec.vendorName || o.vendorName, isLargeTreatment: rec.isLargeTreatment ?? o.isLargeTreatment })}` : rec.checkStatus}
                              </span>
                            </div>
                            <div style="font-size: 8px; color: #475569; margin-top: 2px;">
                              <strong>Pemeriksa:</strong> ${sanitizePlhStaffName(rec.inspectorName, o.area)}
                              ${rec.handlerType || o.handlerType ? ` • <strong>Pelaksana:</strong> <span style="font-weight: 700; color: ${(rec.handlerType || o.handlerType) === 'Vendor Luar' ? '#c2410c' : '#047857'};">${(rec.handlerType || o.handlerType) === 'Vendor Luar' ? (rec.vendorName || o.vendorName ? `Vendor (${rec.vendorName || o.vendorName})` : 'Vendor Luar') : 'Tim PLH'}</span>` : ''}
                            </div>
                            ${rec.notes ? `<div style="font-size: 8px; color: #334155; font-style: italic; margin-top: 2px;">"${rec.notes}"</div>` : ''}
                            ${rec.treatmentReport ? `<div style="font-size: 8px; color: #065f46; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 3px; padding: 2px 4px; margin-top: 2px; font-weight: 700;">🛠️ Hasil: ${rec.treatmentReport} ${rec.handledByName ? `(Oleh: ${sanitizePlhStaffName(rec.handledByName, o.area)})` : ''}</div>` : ''}
                            ${
                              rec.photoBeforeUrl || rec.photoAfterUrl || rec.drivePhotoBeforeUrl || rec.drivePhotoAfterUrl || (recIdx === 0 && (o.photoBeforeUrl || o.photoAfterUrl))
                                ? `
                              <div style="display: flex; gap: 8px; margin-top: 5px; flex-wrap: wrap;">
                                ${
                                  rec.photoBeforeUrl || rec.drivePhotoBeforeUrl || (recIdx === 0 && (o.photoBeforeUrl || o.drivePhotoBeforeUrl))
                                    ? `
                                  <div style="text-align: center; border: 1px solid #cbd5e1; border-radius: 4px; padding: 3px; background: #ffffff;">
                                    <span style="font-size: 7px; color: #b45309; font-weight: 800; display: block; text-transform: uppercase;">📸 Before (Temuan)</span>
                                    <img src="${formatGoogleDriveImageUrl(rec.photoBeforeUrl || rec.drivePhotoBeforeUrl || o.photoBeforeUrl || o.drivePhotoBeforeUrl)}" style="height: 52px; width: 72px; object-fit: cover; border-radius: 3px; margin-top: 2px;" alt="Before" />
                                    <a href="${getGoogleDriveViewLink(rec.drivePhotoBeforeUrl || rec.photoBeforeUrl || o.drivePhotoBeforeUrl || o.photoBeforeUrl)}" target="_blank" style="font-size: 7px; color: #0284c7; text-decoration: underline; display: block; margin-top: 2px;">Drive</a>
                                  </div>
                                `
                                    : ''
                                }
                                ${
                                  rec.photoAfterUrl || rec.drivePhotoAfterUrl || (recIdx === 0 && (o.photoAfterUrl || o.drivePhotoAfterUrl))
                                    ? `
                                  <div style="text-align: center; border: 1px solid #cbd5e1; border-radius: 4px; padding: 3px; background: #ffffff;">
                                    <span style="font-size: 7px; color: #047857; font-weight: 800; display: block; text-transform: uppercase;">📸 After (Penanganan)</span>
                                    <img src="${formatGoogleDriveImageUrl(rec.photoAfterUrl || rec.drivePhotoAfterUrl || o.photoAfterUrl || o.drivePhotoAfterUrl)}" style="height: 52px; width: 72px; object-fit: cover; border-radius: 3px; margin-top: 2px;" alt="After" />
                                    <a href="${getGoogleDriveViewLink(rec.drivePhotoAfterUrl || rec.photoAfterUrl || o.drivePhotoAfterUrl || o.photoAfterUrl)}" target="_blank" style="font-size: 7px; color: #0284c7; text-decoration: underline; display: block; margin-top: 2px;">Drive</a>
                                  </div>
                                `
                                    : ''
                                }
                              </div>
                            `
                                : ''
                            }
                          </div>
                        `
                          )
                          .join('')}
                      </div>`
                }
              </td>
              <td style="vertical-align: top;">
                <div style="display: flex; flex-direction: column; gap: 4px;">
                  ${stages
                    .map(
                      (st) => `
                    <div style="background-color: ${st.badgeBg}; border: 1px solid ${st.badgeBorder}; border-radius: 4px; padding: 3px 5px;">
                      <div style="font-weight: 800; font-size: 8px; color: ${st.badgeText};">
                        ${st.badgeLabel}
                      </div>
                      <div style="font-size: 7px; color: #475569; font-weight: 700; margin-top: 1px;">
                        ${st.periodLabel}
                      </div>
                      ${st.dateText ? `<div style="font-size: 6.5px; color: #64748b; margin-top: 1px;">📅 ${st.dateText}</div>` : ''}
                    </div>
                  `
                    )
                    .join('')}
                </div>
              </td>
            </tr>
          `;
                    }
                  )
                  .join('')
          }
        </tbody>
      </table>

      ${getPlhStatusExplanationBlock()}

      <!-- Tanda Tangan Resmi Yayasan Lazuardi FM -->
      <div class="signature-grid" style="grid-template-columns: repeat(3, 1fr); margin-top: 35px;">
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">
            ${selectedStaffNames && selectedStaffNames.length > 1 ? `PETUGAS PLH TERKAIT (${selectedStaffNames.length} STAF)` : 'PETUGAS PENANGGUNG JAWAB AREA'}
          </div>
          <div class="signature-box" style="font-size: 8.5px; line-height: 1.4;">
            ${
              selectedStaffNames && selectedStaffNames.length > 1
                ? `<strong>${selectedStaffNames.map((n) => sanitizePlhStaffName(n, areaName)).join(' • ')}</strong><br/><span style="font-size: 8px; color: #64748b;">Tim Staff Divisi PLH</span>`
                : `<strong>${sanitizePlhStaffName(assignedStaffName, areaName) || 'Petugas Area'}</strong><br/><span style="font-size: 8.5px; color: #64748b;">Staff Divisi PLH</span>`
            }
          </div>
        </div>
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">KORDINATOR DIVISI PLH</div>
          <div class="signature-box">
            <strong>Rahmat Hidayat</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Kordinator Lapangan PLH</span>
          </div>
        </div>
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">KEPALA BAGIAN FM</div>
          <div class="signature-box">
            <strong>Alpian</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Kepala Bagian Facility Management</span>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;
};

/**
 * 3. Unduh / Cetak Surat Perintah Kerja Job Bareng / Insidental (Bisa untuk Divisi OB maupun PLH)
 */
export const generateJobBarengPdf = (job: JobBareng): string => {
  const division = job.division || 'OB';
  const divisionText = division === 'PLH' ? 'PLH (PEMELIHARAAN LINGKUNGAN HIDUP)' : 'OB & OG (OFFICE BOY & OFFICE GIRL)';
  const docNumber = `SPK-JOB-${division}-${job.id.toUpperCase()}`;

  return `
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8">
      <title>${docNumber} - Surat Perintah Kerja Job Bareng</title>
      ${getPrintStyles()}
    </head>
    <body>
      ${getLazuardiLetterhead(divisionText, 'SURAT PERINTAH KERJA (SPK) JOB BARENG & TUGAS TIM', docNumber)}

      <div class="meta-box">
        <div class="meta-grid">
          <div class="meta-item">
            <span class="meta-label">Judul Pekerjaan:</span>
            <span class="meta-value" style="font-size: 12px; color: #047857;">${job.title}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Tanggal Pelaksanaan:</span>
            <span class="meta-value">${formatJakartaDisplayDate(job.date)}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Divisi Sasaran:</span>
            <span class="meta-value">${division === 'Semua' ? 'Seluruh Divisi FM (OB & OG & PLH)' : division === 'OB' ? 'Divisi OB & OG (Office Boy & Office Girl)' : `Divisi ${division}`}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Unit / Area Target:</span>
            <span class="meta-value">${job.targetUnit} • ${job.targetArea || 'Area Terkait'}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Jenis Penugasan:</span>
            <span class="badge ${job.taskType === 'insidental' ? 'badge-urgent' : 'badge-vendor'}">
              ${job.taskType === 'insidental' ? 'Insidental / Darurat' : 'Job Bareng / Kerja Bakti'}
            </span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Status Pekerjaan:</span>
            <span class="badge badge-completed">${job.status}</span>
          </div>
        </div>
      </div>

      <h4 style="font-size: 11.5px; font-weight: 800; color: #0f172a; margin: 12px 0 6px 0; text-transform: uppercase;">
        A. DESKRIPSI & PETUNJUK TEKNIS PEKERJAAN
      </h4>
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; font-size: 11px; line-height: 1.6; margin-bottom: 15px;">
        ${job.description || 'Lakukan pembersihan dan penataan sesuai standar SOP Facility Management Lazuardi.'}
      </div>

      <h4 style="font-size: 11.5px; font-weight: 800; color: #0f172a; margin: 12px 0 6px 0; text-transform: uppercase;">
        B. TIM PETUGAS YANG DITUGASKAN & KEHADIRAN
      </h4>
      <table>
        <thead>
          <tr>
            <th style="width: 6%;">No</th>
            <th style="width: 45%;">Nama Petugas Ditugaskan</th>
            <th style="width: 25%;">Peran / Divisi</th>
            <th style="width: 24%;">Status Penyelesaian</th>
          </tr>
        </thead>
        <tbody>
          ${
            job.assignedUserNames && job.assignedUserNames.length > 0
              ? job.assignedUserNames
                  .map((name, idx) => {
                    const isDone = job.completedUserNames?.includes(name);
                    return `
                <tr>
                  <td style="text-align: center; font-weight: 700;">${idx + 1}</td>
                  <td style="font-weight: 700; color: #0f172a;">${name}</td>
                  <td>Staff Divisi ${division}</td>
                  <td>
                    <span class="badge ${isDone ? 'badge-completed' : 'badge-medium'}">
                      ${isDone ? 'Selesai Dikerjakan' : 'Ditugaskan'}
                    </span>
                  </td>
                </tr>
              `;
                  })
                  .join('')
              : `
            <tr>
              <td colspan="4" style="text-align: center; padding: 10px; color: #64748b;">
                Tugas bersama terbuka untuk seluruh staf Unit ${job.targetUnit} / Divisi ${division}
              </td>
            </tr>
          `
          }
        </tbody>
      </table>

      <!-- Tanda Tangan -->
      <div class="signature-grid" style="grid-template-columns: repeat(3, 1fr); margin-top: 40px;">
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">PEMBUAT TUGAS / PELAPOR</div>
          <div class="signature-box">
            <strong>${job.createdByName || 'Kordinator FM'}</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Kordinator Lapangan</span>
          </div>
        </div>
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">PERWAKILAN TIM PETUGAS</div>
          <div class="signature-box">
            <strong>${job.completedUserNames?.[0] || job.assignedUserNames?.[0] || 'Ketua Tim'}</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Pelaksana Tugas</span>
          </div>
        </div>
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">KEPALA BAGIAN FM</div>
          <div class="signature-box">
            <strong>Alpian</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Kepala Bagian Facility Management</span>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;
};

export interface WorkOrderSummaryPdfOptions {
  division?: 'Semua' | 'OB' | 'PLH';
  periodType?: 'daily' | 'weekly' | 'monthly' | 'all';
  periodLabel?: string;
  startDate?: string;
  endDate?: string;
  unitFilter?: string;
  statusFilter?: string;
  categoryFilter?: 'Semua' | 'Harian' | 'Mingguan' | 'Bulanan';
  staffName?: string;
  staffNames?: string[];
  adhocTasks?: AdhocDailyTask[];
  treeWorkOrders?: TreeWorkOrder[];
  title?: string;
}

export type AdminPdfSectionKey =
  | 'ringkasan_kpi'
  | 'nilai_kordinator'
  | 'sop_kriteria'
  | 'work_order'
  | 'job_bareng'
  | 'inspeksi_silang'
  | 'dinas_luar'
  | 'pohon_plh'
  | 'pekerjaan_tambahan_plh';

export interface ComprehensiveAdminPdfOptions extends WorkOrderSummaryPdfOptions {
  sections: AdminPdfSectionKey[];
  taskLogs: TaskLog[];
  masterTasks: MasterTask[];
  jobBarengList: JobBareng[];
  weeklyScores: WeeklyScore[];
  peerInspections?: PeerInspection[];
  dinasRequests?: DinasRequest[];
  treeWorkOrders?: TreeWorkOrder[];
  adhocTasks?: AdhocDailyTask[];
  users: User[];
  generatedByName?: string;
}

interface WorkOrderReportItem {
  id: string;
  date: string;
  timestamp?: string;
  timingType?: string;
  division: string;
  unit: string;
  area?: string;
  taskTitle: string;
  category: string;
  userName: string;
  userRole?: string;
  status: string;
  isLate?: boolean;
  lateReason?: string;
  photoUrl?: string;
  notes?: string;
  kordinatorScore?: number;
  kordinatorNotes?: string;
  isDone: boolean;
  isTreeHandling?: boolean;
}

function buildWorkOrderReportData(
  taskLogsInput: TaskLog[],
  masterTasks: MasterTask[],
  users: User[],
  options?: WorkOrderSummaryPdfOptions
) {
  // Ensure any local PLH AdhocDailyTask not yet mirrored in taskLogsInput is included once
  const existingLogIds = new Set((taskLogsInput || []).map((l) => l.id));
  const extraAdhocLogs: TaskLog[] = (options?.adhocTasks || [])
    .filter((a) => {
      const logId = `tl-adhoc-${a.id}`;
      if (existingLogIds.has(logId) || existingLogIds.has(a.id)) return false;
      return true;
    })
    .map((a) => ({
      id: `tl-adhoc-${a.id}`,
      timestamp: a.createdAt || new Date().toISOString(),
      date: a.date,
      userId: a.userId,
      userName: a.userName,
      userRole: 'user',
      division: a.division || 'PLH',
      unit: 'Semua Unit',
      taskId: a.id,
      taskTitle: `[Tugas Tambahan PLH] ${a.title} (${a.area})`,
      category: 'Insidental',
      isIncidental: true,
      timingType: 'anytime',
      status: a.status === 'Selesai' ? 'Selesai' : 'Pending',
      isLate: false,
      photoUrl: a.drivePhotoUrl || a.photoUrl,
      notes: a.notes,
      area: a.area,
    }));
  const taskLogs = extraAdhocLogs.length > 0 ? [...taskLogsInput, ...extraAdhocLogs] : taskLogsInput;

  const division = options?.division || 'Semua';
  const startDate = options?.startDate;
  const endDate = options?.endDate;
  const unitFilter = options?.unitFilter && options.unitFilter !== 'Semua' ? options.unitFilter : null;
  const statusFilter = options?.statusFilter && options.statusFilter !== 'Semua' ? options.statusFilter : null;
  const categoryFilter = options?.categoryFilter && options.categoryFilter !== 'Semua' ? options.categoryFilter : null;
  const staffFilter = options?.staffName && options.staffName !== 'Semua' ? options.staffName : null;
  const staffNamesList =
    options?.staffNames && options.staffNames.length > 0
      ? options.staffNames.map((s) => s.trim().toLowerCase()).filter(Boolean)
      : null;

  const matchesStaffQuery = (name?: string, username?: string, id?: string): boolean => {
    if (!staffNamesList && !staffFilter) return true;
    const candidates = [name, username, id].map((v) => (v || '').trim().toLowerCase()).filter(Boolean);
    if (candidates.length === 0) return false;
    const targets = staffNamesList || [staffFilter!.trim().toLowerCase()];
    return targets.some((t) => candidates.some((c) => c === t || c.includes(t) || t.includes(c)));
  };

  const today = getJakartaDateString();
  const isAllTime = !startDate && !endDate;
  const getLogDate = (l: TaskLog): string =>
    normalizeDateString(l.date) || normalizeDateString(l.timestamp);

  const matchesScopeFilters = (l: TaskLog): boolean => {
    if (division !== 'Semua' && (l.division || 'OB') !== division) return false;
    if (unitFilter && l.unit !== unitFilter && l.unit !== 'Semua Unit') return false;
    if (!matchesStaffQuery(l.userName, undefined, l.userId)) return false;
    return true;
  };

  const allNormalizedLogDates = Array.from(
    new Set(taskLogs.map((l) => getLogDate(l)).filter(Boolean))
  ).sort();

  const scopedLogDates = Array.from(
    new Set(
      taskLogs
        .filter(matchesScopeFilters)
        .map((l) => getLogDate(l))
        .filter(Boolean)
    )
  ).sort();

  const dateSet = new Set<string>();
  let startD = startDate || today;
  let endD = endDate || today;

  if (isAllTime) {
    const sourceDates = scopedLogDates.length > 0 ? scopedLogDates : allNormalizedLogDates;
    sourceDates.forEach((d) => dateSet.add(d));
    if (dateSet.size === 0) {
      dateSet.add(today);
    }
    const sortedSource = Array.from(dateSet).sort();
    startD = sortedSource[0];
    endD = sortedSource[sortedSource.length - 1];
  } else {
    if (!startDate && endDate) {
      const earlierDates = (scopedLogDates.length > 0 ? scopedLogDates : allNormalizedLogDates).filter(
        (d) => d <= endDate
      );
      startD = earlierDates.length > 0 ? earlierDates[0] : endDate;
    } else if (startDate && !endDate) {
      startD = startDate;
      endD = today;
    }

    if (startD === endD) {
      dateSet.add(startD);
    } else {
      allNormalizedLogDates.forEach((d) => {
        if (d >= startD && d <= endD) {
          dateSet.add(d);
        }
      });
      dateSet.add(startD);
      dateSet.add(endD);
    }
  }
  const datesInRange = Array.from(dateSet).sort();

  let targetUsers = (users || []).filter((u) => {
    if (u.role === 'admin' || u.role === 'kepala_unit') return false;
    if (division !== 'Semua' && u.division && u.division !== division) return false;
    if (!matchesStaffQuery(u.name, u.username, u.id)) return false;
    if (unitFilter && u.unit !== unitFilter && u.assignedArea !== unitFilter && u.unit !== 'Semua Unit') return false;
    return true;
  });

  if (targetUsers.length === 0) {
    let userNames = Array.from(new Set(taskLogs.map((l) => l.userName).filter(Boolean)));
    if (staffNamesList || staffFilter) {
      userNames = userNames.filter((name) => matchesStaffQuery(name));
    }
    targetUsers = userNames.map((name) => {
      const log = taskLogs.find((l) => l.userName === name);
      return {
        id: log?.userId || `user-${name}`,
        username: log?.userId || name,
        name: name,
        role: log?.userRole || 'user',
        division: log?.division || (division === 'PLH' ? 'PLH' : 'OB'),
        unit: log?.unit || 'Semua Unit',
        status: 'Aktif',
      } as User;
    });
  }

  const items: WorkOrderReportItem[] = [];
  const processedLogIds = new Set<string>();

  const treeOrdersList = options?.treeWorkOrders || StorageService.getTreeWorkOrders();
  const treeById = new Map<string, TreeWorkOrder>();
  const treeByName = new Map<string, TreeWorkOrder>();
  treeOrdersList.forEach((tr) => {
    if (tr.id) treeById.set(tr.id, tr);
    if (tr.treeName) treeByName.set(tr.treeName.trim().toLowerCase(), tr);
  });

  const isTreeInspectionLog = (l: TaskLog): boolean => {
    const idLow = (l.id || '').toLowerCase();
    const tidLow = (l.taskId || '').toLowerCase();
    const titleLow = (l.taskTitle || '').toLowerCase();
    return (
      idLow.startsWith('tl-tree-') ||
      tidLow.startsWith('two-') ||
      titleLow.includes('inspeksi ceklis:')
    );
  };

  const resolveTreeHandlingForLog = (l: TaskLog): { isHandling: boolean; statusLabel: string } => {
    if (!isTreeInspectionLog(l)) return { isHandling: false, statusLabel: '' };
    const rawStatus = (l.status || '').trim();
    const isLogPending = rawStatus !== 'Selesai' && rawStatus !== 'Dinas Luar';
    let tree = l.taskId ? treeById.get(l.taskId) : undefined;
    if (!tree && l.taskTitle) {
      const cleanedTitle = l.taskTitle
        .replace(/^inspeksi ceklis:\s*/i, '')
        .replace(/\s*\([^)]+\)\s*$/, '')
        .trim()
        .toLowerCase();
      tree = treeByName.get(cleanedTitle);
    }
    if (!isLogPending && (!tree || !isTreeUnderTreatment(tree))) {
      return { isHandling: false, statusLabel: '' };
    }
    if (tree && isTreeUnderTreatment(tree)) {
      return { isHandling: true, statusLabel: getTreeHandlingStatusLabel(tree) };
    }
    const combinedText = `${l.notes || ''} ${l.taskTitle || ''}`.toLowerCase();
    const isVendor = combinedText.includes('vendor');
    return {
      isHandling: true,
      statusLabel: isVendor ? 'Perlu Penanganan oleh Vendor' : 'Perlu Penanganan oleh Tim PLH',
    };
  };

  const isUserLogMatch = (l: TaskLog, user: User): boolean => {
    return (
      l.userId === user.id ||
      Boolean(
        l.userName &&
          user.name &&
          (l.userName.trim().toLowerCase() === user.name.trim().toLowerCase() ||
            l.userName.toLowerCase().includes(user.name.toLowerCase()) ||
            user.name.toLowerCase().includes(l.userName.toLowerCase()))
      ) ||
      Boolean(
        l.userName &&
          user.username &&
          l.userName.trim().toLowerCase() === user.username.trim().toLowerCase()
      )
    );
  };

  const isTaskMatch = (l: TaskLog, mTask: MasterTask): boolean => {
    return (
      Boolean(l.taskId && l.taskId === mTask.id) ||
      Boolean(
        l.taskTitle &&
          mTask.title &&
          (l.taskTitle.trim().toLowerCase() === mTask.title.trim().toLowerCase() ||
            l.taskTitle.toLowerCase().includes(mTask.title.toLowerCase()) ||
            mTask.title.toLowerCase().includes(l.taskTitle.toLowerCase()))
      )
    );
  };

  const getCategoryBucketFromFields = (category?: string, taskId?: string): 'daily' | 'weekly' | 'monthly' => {
    const catLower = (category || '').trim().toLowerCase();
    const idLower = (taskId || '').trim().toLowerCase();
    if (
      catLower.includes('minggu') ||
      catLower.includes('pekan') ||
      catLower.includes('weekly') ||
      idLower.includes('wk-') ||
      idLower.includes('-wk')
    ) {
      return 'weekly';
    }
    if (
      catLower.includes('bulan') ||
      catLower.includes('monthly') ||
      idLower.includes('mo-') ||
      idLower.includes('-mo')
    ) {
      return 'monthly';
    }
    return 'daily';
  };

  const getMasterCategoryBucket = (mTask: MasterTask): 'daily' | 'weekly' | 'monthly' =>
    getCategoryBucketFromFields(mTask.category, mTask.id);

  // Precompute weeks (Senin..Minggu) overlapping [startD, endD]
  const weekMondaySet = new Set<string>();
  datesInRange.forEach((d) => weekMondaySet.add(getMondayOfWeek(d)));
  if (startD && endD && startD <= endD) {
    let curMon = getMondayOfWeek(startD);
    const endMon = getMondayOfWeek(endD);
    let guard = 0;
    while (curMon <= endMon && guard < 120) {
      weekMondaySet.add(curMon);
      const [y, m, day] = curMon.split('-').map(Number);
      const next = new Date(Date.UTC(y, m - 1, day + 7));
      curMon = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
      guard++;
    }
  }
  const weekMondaysInRange = Array.from(weekMondaySet).sort();

  // Precompute months (YYYY-MM) overlapping [startD, endD]
  const monthSet = new Set<string>();
  datesInRange.forEach((d) => {
    if (d.length >= 7) monthSet.add(d.substring(0, 7));
  });
  if (startD && endD && startD <= endD) {
    let curYm = startD.substring(0, 7);
    const endYm = endD.substring(0, 7);
    let guard = 0;
    while (curYm <= endYm && guard < 60) {
      monthSet.add(curYm);
      const [y, m] = curYm.split('-').map(Number);
      const next = new Date(Date.UTC(y, m, 1));
      curYm = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`;
      guard++;
    }
  }
  const monthsInRange = Array.from(monthSet).sort();

  targetUsers.forEach((user) => {
    let assignedMasterTasks = (masterTasks || []).filter(
      (t) => t.isActive !== false && isTaskAssignedToUser(t, user)
    );

    if (assignedMasterTasks.length === 0) {
      assignedMasterTasks = (masterTasks || []).filter(
        (t) => t.isActive !== false && (t.division || 'OB') === (user.division || 'OB')
      );
    }

    const dailyMasterTasks = assignedMasterTasks.filter((t) => getMasterCategoryBucket(t) === 'daily');
    const weeklyMasterTasks = assignedMasterTasks.filter((t) => getMasterCategoryBucket(t) === 'weekly');
    const monthlyMasterTasks = assignedMasterTasks.filter((t) => getMasterCategoryBucket(t) === 'monthly');

    const userLogs = taskLogs.filter((l) => isUserLogMatch(l, user));

    // 1. Evaluasi Tugas Harian & Job Bareng per tanggal
    datesInRange.forEach((d) => {
      dailyMasterTasks.forEach((mTask) => {
        const matchLog = userLogs.find((l) => {
          if (processedLogIds.has(l.id)) return false;
          return getLogDate(l) === d && isTaskMatch(l, mTask);
        });

        if (matchLog) {
          processedLogIds.add(matchLog.id);
          const rawStatus = (matchLog.status || '').trim();
          const isDone = rawStatus === 'Selesai' || rawStatus === 'Dinas Luar';
          const finalStatus = isDone
            ? (matchLog.isLate ? 'Selesai (Terlambat)' : rawStatus)
            : 'Tidak Dikerjakan';
          items.push({
            id: matchLog.id,
            date: d,
            timestamp: matchLog.timestamp,
            timingType: matchLog.timingType || mTask.timingType,
            division: user.division || matchLog.division || 'OB',
            unit: matchLog.unit || user.unit || mTask.unit,
            area: matchLog.area || mTask.area,
            taskTitle: matchLog.taskTitle || mTask.title,
            category: matchLog.category || mTask.category,
            userName: user.name,
            userRole: user.role,
            status: finalStatus,
            isLate: matchLog.isLate,
            lateReason: matchLog.lateReason,
            photoUrl: matchLog.photoUrl,
            notes: matchLog.notes || (isDone ? '' : 'Tugas belum diselesaikan / tidak dikerjakan.'),
            kordinatorScore: matchLog.kordinatorScore,
            kordinatorNotes: matchLog.kordinatorNotes,
            isDone,
          });
        } else {
          const catLower = (mTask.category || 'Harian').toLowerCase();
          const isDailyTask = !catLower.includes('job');
          const isDateOff = isJakartaWeekend(d) || StorageService.isDayOffToday(d).isOff;
          if (isDailyTask && isDateOff) {
            return;
          }
          items.push({
            id: `notdone-${user.id}-${mTask.id}-${d}`,
            date: d,
            timestamp: '',
            timingType: mTask.timingType,
            division: user.division || 'OB',
            unit: user.unit || mTask.unit,
            area: mTask.area,
            taskTitle: mTask.title,
            category: mTask.category,
            userName: user.name,
            userRole: user.role,
            status: 'Tidak Dikerjakan',
            isLate: false,
            lateReason: '',
            photoUrl: '',
            notes: 'Tugas wajib jadwal ini tidak dikerjakan / belum diselesaikan oleh petugas.',
            isDone: false,
          });
        }
      });
    });

    // 2. Evaluasi Tugas Mingguan per siklus Senin s/d Minggu (hanya 1x per minggu, batas akhir hari Minggu)
    weekMondaysInRange.forEach((weekMon) => {
      const weekSun = getSundayOfWeek(weekMon);
      weeklyMasterTasks.forEach((mTask) => {
        const matchLog = userLogs.find((l) => {
          if (processedLogIds.has(l.id)) return false;
          const ld = getLogDate(l);
          if (!ld || ld < weekMon || ld > weekSun) return false;
          if (options?.periodType === 'daily' && ld !== startD) return false;
          return isTaskMatch(l, mTask);
        });

        if (matchLog) {
          const logDate = getLogDate(matchLog) || weekSun;
          const rawStatus = (matchLog.status || '').trim();
          const isDone = rawStatus === 'Selesai' || rawStatus === 'Dinas Luar';
          if (options?.periodType === 'daily' && !isDone) {
            return;
          }
          processedLogIds.add(matchLog.id);
          if (!isAllTime && (logDate < startD || logDate > endD)) {
            return;
          }
          const finalStatus = isDone
            ? (matchLog.isLate ? 'Selesai (Terlambat)' : rawStatus)
            : 'Tidak Dikerjakan';
          items.push({
            id: matchLog.id,
            date: logDate,
            timestamp: matchLog.timestamp,
            timingType: matchLog.timingType || mTask.timingType,
            division: user.division || matchLog.division || 'OB',
            unit: matchLog.unit || user.unit || mTask.unit,
            area: matchLog.area || mTask.area,
            taskTitle: matchLog.taskTitle || mTask.title,
            category: 'Mingguan',
            userName: user.name,
            userRole: user.role,
            status: finalStatus,
            isLate: matchLog.isLate,
            lateReason: matchLog.lateReason,
            photoUrl: matchLog.photoUrl,
            notes: matchLog.notes || (isDone ? '' : 'Tugas mingguan belum diselesaikan.'),
            kordinatorScore: matchLog.kordinatorScore,
            kordinatorNotes: matchLog.kordinatorNotes,
            isDone,
          });
        } else if (
          options?.periodType !== 'daily' &&
          weekSun >= startD &&
          weekSun <= endD &&
          today >= weekSun
        ) {
          items.push({
            id: `notdone-wk-${user.id}-${mTask.id}-${weekSun}`,
            date: weekSun,
            timestamp: '',
            timingType: mTask.timingType,
            division: user.division || 'OB',
            unit: user.unit || mTask.unit,
            area: mTask.area,
            taskTitle: mTask.title,
            category: 'Mingguan',
            userName: user.name,
            userRole: user.role,
            status: 'Tidak Dikerjakan',
            isLate: false,
            lateReason: '',
            photoUrl: '',
            notes: `Tugas mingguan (${formatJakartaDisplayDate(weekMon)} s/d ${formatJakartaDisplayDate(weekSun)}) tidak dikerjakan hingga hari Minggu.`,
            isDone: false,
          });
        }
      });
    });

    // 3. Evaluasi Tugas Bulanan per siklus Tanggal 1 s/d Akhir Bulan sebelum ganti bulan (hanya 1x per bulan)
    monthsInRange.forEach((ym) => {
      const { startDate: mStart, endDate: mEnd } = getMonthStartAndEnd(ym);
      monthlyMasterTasks.forEach((mTask) => {
        const matchLog = userLogs.find((l) => {
          if (processedLogIds.has(l.id)) return false;
          const ld = getLogDate(l);
          if (!ld || ld < mStart || ld > mEnd) return false;
          if (options?.periodType === 'daily' && ld !== startD) return false;
          return isTaskMatch(l, mTask);
        });

        if (matchLog) {
          const logDate = getLogDate(matchLog) || mEnd;
          const rawStatus = (matchLog.status || '').trim();
          const isDone = rawStatus === 'Selesai' || rawStatus === 'Dinas Luar';
          if (options?.periodType === 'daily' && !isDone) {
            return;
          }
          processedLogIds.add(matchLog.id);
          if (!isAllTime && (logDate < startD || logDate > endD)) {
            return;
          }
          const finalStatus = isDone
            ? (matchLog.isLate ? 'Selesai (Terlambat)' : rawStatus)
            : 'Tidak Dikerjakan';
          items.push({
            id: matchLog.id,
            date: logDate,
            timestamp: matchLog.timestamp,
            timingType: matchLog.timingType || mTask.timingType,
            division: user.division || matchLog.division || 'OB',
            unit: matchLog.unit || user.unit || mTask.unit,
            area: matchLog.area || mTask.area,
            taskTitle: matchLog.taskTitle || mTask.title,
            category: 'Bulanan',
            userName: user.name,
            userRole: user.role,
            status: finalStatus,
            isLate: matchLog.isLate,
            lateReason: matchLog.lateReason,
            photoUrl: matchLog.photoUrl,
            notes: matchLog.notes || (isDone ? '' : 'Tugas bulanan belum diselesaikan.'),
            kordinatorScore: matchLog.kordinatorScore,
            kordinatorNotes: matchLog.kordinatorNotes,
            isDone,
          });
        } else if (
          options?.periodType !== 'daily' &&
          mEnd >= startD &&
          mEnd <= endD &&
          today >= mEnd
        ) {
          items.push({
            id: `notdone-mo-${user.id}-${mTask.id}-${mEnd}`,
            date: mEnd,
            timestamp: '',
            timingType: mTask.timingType,
            division: user.division || 'OB',
            unit: user.unit || mTask.unit,
            area: mTask.area,
            taskTitle: mTask.title,
            category: 'Bulanan',
            userName: user.name,
            userRole: user.role,
            status: 'Tidak Dikerjakan',
            isLate: false,
            lateReason: '',
            photoUrl: '',
            notes: `Tugas bulanan periode ${ym} tidak dikerjakan hingga akhir bulan (${formatJakartaDisplayDate(mEnd)}).`,
            isDone: false,
          });
        }
      });
    });

    // 4. Log tambahan / insidental lainnya dalam rentang tanggal
    datesInRange.forEach((d) => {
      const extraLogs = taskLogs.filter((l) => {
        if (processedLogIds.has(l.id)) return false;
        const logDate = getLogDate(l);
        if (logDate !== d) return false;
        return isUserLogMatch(l, user);
      });

      extraLogs.forEach((l) => {
        processedLogIds.add(l.id);
        const rawStatus = (l.status || '').trim();
        const isDone = rawStatus === 'Selesai' || rawStatus === 'Dinas Luar';
        const treeHandling = resolveTreeHandlingForLog(l);
        // Khusus pohon yang harus ditangani: jangan masukkan ke laporan mingguan & jangan tampilkan "Tidak Dikerjakan"
        if (treeHandling.isHandling) {
          if (options?.periodType === 'weekly') {
            return;
          }
          items.push({
            id: l.id,
            date: d,
            timestamp: l.timestamp,
            timingType: l.timingType || 'anytime',
            division: user.division || l.division || 'PLH',
            unit: l.unit || user.unit || 'Semua Unit',
            area: l.area,
            taskTitle: l.taskTitle,
            category: 'Penanganan Pohon PLH',
            userName: user.name,
            userRole: user.role,
            status: treeHandling.statusLabel,
            isLate: false,
            lateReason: '',
            photoUrl: l.photoUrl,
            notes: l.notes || treeHandling.statusLabel,
            kordinatorScore: l.kordinatorScore,
            kordinatorNotes: l.kordinatorNotes,
            isDone: false,
            isTreeHandling: true,
          });
          return;
        }

        const bucket = getCategoryBucketFromFields(l.category, l.taskId);
        // Jangan tampilkan log kosong "Tidak Dikerjakan" milik tugas Mingguan/Bulanan pada hari biasa
        if (!isDone && (bucket === 'weekly' || bucket === 'monthly')) {
          return;
        }
        const finalStatus = isDone
          ? (l.isLate ? 'Selesai (Terlambat)' : rawStatus)
          : 'Tidak Dikerjakan';
        items.push({
          id: l.id,
          date: d,
          timestamp: l.timestamp,
          timingType: l.timingType || 'anytime',
          division: user.division || l.division || 'OB',
          unit: l.unit || user.unit,
          area: l.area,
          taskTitle: l.taskTitle,
          category: bucket === 'weekly' ? 'Mingguan' : bucket === 'monthly' ? 'Bulanan' : (l.category || 'Insidental'),
          userName: user.name,
          userRole: user.role,
          status: finalStatus,
          isLate: l.isLate,
          lateReason: l.lateReason,
          photoUrl: l.photoUrl,
          notes: l.notes || (isDone ? '' : 'Tugas insidental tidak dikerjakan.'),
          kordinatorScore: l.kordinatorScore,
          kordinatorNotes: l.kordinatorNotes,
          isDone,
        });
      });
    });
  });

  taskLogs.forEach((l) => {
    if (processedLogIds.has(l.id)) return;
    if (!matchesScopeFilters(l)) return;
    const logDate = getLogDate(l);
    if (!logDate || logDate < startD || logDate > endD) return;
    processedLogIds.add(l.id);
    const rawStatus = (l.status || '').trim();
    const isDone = rawStatus === 'Selesai' || rawStatus === 'Dinas Luar';
    const treeHandling = resolveTreeHandlingForLog(l);
    if (treeHandling.isHandling) {
      if (options?.periodType === 'weekly') {
        return;
      }
      items.push({
        id: l.id,
        date: logDate,
        timestamp: l.timestamp,
        timingType: l.timingType || 'anytime',
        division: l.division || 'PLH',
        unit: l.unit || 'Semua Unit',
        area: l.area,
        taskTitle: l.taskTitle,
        category: 'Penanganan Pohon PLH',
        userName: l.userName,
        userRole: l.userRole,
        status: treeHandling.statusLabel,
        isLate: false,
        lateReason: '',
        photoUrl: l.photoUrl,
        notes: l.notes || treeHandling.statusLabel,
        kordinatorScore: l.kordinatorScore,
        kordinatorNotes: l.kordinatorNotes,
        isDone: false,
        isTreeHandling: true,
      });
      return;
    }

    const bucket = getCategoryBucketFromFields(l.category, l.taskId);
    if (!isDone && (bucket === 'weekly' || bucket === 'monthly')) {
      return;
    }
    const finalStatus = isDone
      ? (l.isLate ? 'Selesai (Terlambat)' : rawStatus)
      : 'Tidak Dikerjakan';
    items.push({
      id: l.id,
      date: logDate,
      timestamp: l.timestamp,
      timingType: l.timingType || 'anytime',
      division: l.division || 'OB',
      unit: l.unit,
      area: l.area,
      taskTitle: l.taskTitle,
      category: bucket === 'weekly' ? 'Mingguan' : bucket === 'monthly' ? 'Bulanan' : l.category,
      userName: l.userName,
      userRole: l.userRole,
      status: finalStatus,
      isLate: l.isLate,
      lateReason: l.lateReason,
      photoUrl: l.photoUrl,
      notes: l.notes,
      kordinatorScore: l.kordinatorScore,
      kordinatorNotes: l.kordinatorNotes,
      isDone,
    });
  });

  if (items.length === 0) {
    taskLogs.forEach((l) => {
      if (!matchesScopeFilters(l)) return;
      const logDate = getLogDate(l) || today;
      if (logDate < startD || logDate > endD) return;
      const rawStatus = (l.status || '').trim();
      const isDone = rawStatus === 'Selesai' || rawStatus === 'Dinas Luar';
      const treeHandling = resolveTreeHandlingForLog(l);
      if (treeHandling.isHandling) {
        if (options?.periodType === 'weekly') {
          return;
        }
        items.push({
          id: l.id,
          date: logDate,
          timestamp: l.timestamp,
          timingType: l.timingType || 'anytime',
          division: l.division || 'PLH',
          unit: l.unit || 'Semua Unit',
          area: l.area,
          taskTitle: l.taskTitle,
          category: 'Penanganan Pohon PLH',
          userName: l.userName,
          userRole: l.userRole,
          status: treeHandling.statusLabel,
          isLate: false,
          lateReason: '',
          photoUrl: l.photoUrl,
          notes: l.notes || treeHandling.statusLabel,
          kordinatorScore: l.kordinatorScore,
          kordinatorNotes: l.kordinatorNotes,
          isDone: false,
          isTreeHandling: true,
        });
        return;
      }

      const bucket = getCategoryBucketFromFields(l.category, l.taskId);
      if (!isDone && (bucket === 'weekly' || bucket === 'monthly')) {
        return;
      }
      items.push({
        id: l.id,
        date: logDate,
        timestamp: l.timestamp,
        timingType: l.timingType || 'anytime',
        division: l.division || 'OB',
        unit: l.unit,
        area: l.area,
        taskTitle: l.taskTitle,
        category: bucket === 'weekly' ? 'Mingguan' : bucket === 'monthly' ? 'Bulanan' : l.category,
        userName: l.userName,
        userRole: l.userRole,
        status: l.status,
        isLate: l.isLate,
        lateReason: l.lateReason,
        photoUrl: l.photoUrl,
        notes: l.notes,
        kordinatorScore: l.kordinatorScore,
        kordinatorNotes: l.kordinatorNotes,
        isDone,
      });
    });
  }

  const scopedItems = categoryFilter
    ? items.filter((item) => {
        const bucket = getCategoryBucketFromFields(item.category, item.id);
        if (categoryFilter === 'Mingguan') return bucket === 'weekly';
        if (categoryFilter === 'Bulanan') return bucket === 'monthly';
        return bucket === 'daily';
      })
    : items;

  let displayedItems = scopedItems;
  if (statusFilter) {
    if (statusFilter === 'Tidak Dikerjakan') {
      displayedItems = scopedItems.filter((i) => i.status === 'Tidak Dikerjakan' && !i.isTreeHandling);
    } else if (statusFilter === 'Terlambat') {
      displayedItems = scopedItems.filter((i) => i.isLate || i.status === 'Terlambat');
    } else if (statusFilter === 'Terlambat_SudahLapor') {
      displayedItems = scopedItems.filter((i) => (i.isLate || i.status === 'Terlambat') && Boolean(i.lateReason?.trim()));
    } else if (statusFilter === 'Terlambat_BelumLapor') {
      displayedItems = scopedItems.filter((i) => (i.isLate || i.status === 'Terlambat') && !i.lateReason?.trim());
    } else if (statusFilter === 'Selesai') {
      displayedItems = scopedItems.filter((i) => i.status === 'Selesai' && !i.isLate);
    } else {
      displayedItems = scopedItems.filter((i) => i.status === statusFilter);
    }
  }

  const timingOrder: Record<string, number> = { pre_readiness: 1, anytime: 2, clock_out: 3 };
  displayedItems.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    const orderA = timingOrder[a.timingType || 'anytime'] || 2;
    const orderB = timingOrder[b.timingType || 'anytime'] || 2;
    if (orderA !== orderB) return orderA - orderB;
    return a.userName.localeCompare(b.userName);
  });

  const nonHandlingItems = scopedItems.filter((i) => !i.isTreeHandling);
  const totalAssigned = nonHandlingItems.length;
  const finishedTasks = nonHandlingItems.filter((i) => i.isDone).length;
  const notDoneTasks = nonHandlingItems.filter((i) => !i.isDone).length;
  const lateTasks = scopedItems.filter((i) => i.isLate).length;
  const percentDone = totalAssigned > 0 ? Math.round((finishedTasks / totalAssigned) * 100) : 0;
  const percentNotDone = totalAssigned > 0 ? 100 - percentDone : 0;
  const withPhotos = scopedItems.filter((i) => Boolean(i.photoUrl)).length;
  const uniqueStaff = Array.from(new Set(scopedItems.map((i) => i.userName).filter(Boolean)));

  const periodText = options?.periodLabel
    ? options.periodLabel
    : isAllTime
    ? datesInRange.length > 1
      ? `Semua Waktu (${formatJakartaDisplayDate(datesInRange[0])} s/d ${formatJakartaDisplayDate(datesInRange[datesInRange.length - 1])})`
      : 'Semua Waktu (Keseluruhan Riwayat Tersimpan)'
    : options?.periodType === 'daily' || (startDate && endDate && startDate === endDate)
    ? `Harian: ${formatJakartaDisplayDate(startDate || startD)}`
    : options?.periodType === 'weekly'
    ? `Mingguan: ${formatJakartaDisplayDate(startDate || startD)} s/d ${formatJakartaDisplayDate(endDate || today)}`
    : options?.periodType === 'monthly'
    ? `Bulanan: ${formatJakartaDisplayDate(startDate || startD)} s/d ${formatJakartaDisplayDate(endDate || today)}`
    : `${startDate ? formatJakartaDisplayDate(startDate) : formatJakartaDisplayDate(startD)} s/d ${endDate ? formatJakartaDisplayDate(endDate) : formatJakartaDisplayDate(today)}`;

  return {
    items: scopedItems,
    displayedItems,
    totalAssigned,
    finishedTasks,
    notDoneTasks,
    lateTasks,
    percentDone,
    percentNotDone,
    withPhotos,
    uniqueStaff,
    periodText,
    datesInRange,
    startD,
    endD,
    isAllTime,
  };
}

const renderWorkOrderTableHtml = (displayedItems: WorkOrderReportItem[]): string => `
  <table>
    <thead>
      <tr>
        <th style="width: 4%;">No</th>
        <th style="width: 14%;">Waktu & Jadwal</th>
        <th style="width: 14%;">Divisi & Unit / Area</th>
        <th style="width: 26%;">Uraian Pekerjaan & Standar SOP</th>
        <th style="width: 14%;">Petugas Pelaksana</th>
        <th style="width: 16%;">Status & Foto Bukti (Drive)</th>
        <th style="width: 12%;">Catatan / Keterangan</th>
      </tr>
    </thead>
    <tbody>
      ${
        displayedItems.length === 0
          ? `<tr><td colspan="7" style="text-align: center; color: #94a3b8; padding: 20px;">Tidak ada catatan work order pada periode ini.</td></tr>`
          : displayedItems
              .map(
                (item, idx) => `
        <tr style="${item.isTreeHandling ? 'background-color: #fffbeb;' : !item.isDone ? 'background-color: #fffbfb;' : ''}">
          <td style="text-align: center; font-weight: 700; vertical-align: top;">${idx + 1}</td>
          <td style="vertical-align: top;">
            <div style="font-weight: 800; color: #0f172a; font-size: 9.5px;">${formatJakartaDisplayDate(item.date)}</div>
            ${
              item.timestamp
                ? `<div style="font-size: 8.5px; color: #64748b; font-family: monospace; margin-top: 2px;">
                     ${new Date(item.timestamp).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB
                   </div>
                   ${
                     (item.category || '').toLowerCase().includes('minggu') || (item.category || '').toLowerCase().includes('weekly') || (item.category || '').toLowerCase().includes('pekan')
                       ? `<div style="font-size: 7.5px; color: #1d4ed8; font-weight: 800; margin-top: 2px;">MINGGUAN (1x/Minggu)</div>`
                       : (item.category || '').toLowerCase().includes('bulan') || (item.category || '').toLowerCase().includes('monthly')
                       ? `<div style="font-size: 7.5px; color: #7c3aed; font-weight: 800; margin-top: 2px;">BULANAN (1x/Bulan)</div>`
                       : ''
                   }`
                : `<div style="font-size: 8px; color: ${
                    (item.category || '').toLowerCase().includes('minggu') || (item.category || '').toLowerCase().includes('weekly') || (item.category || '').toLowerCase().includes('pekan')
                      ? '#1d4ed8'
                      : (item.category || '').toLowerCase().includes('bulan') || (item.category || '').toLowerCase().includes('monthly')
                      ? '#7c3aed'
                      : '#dc2626'
                  }; font-weight: 800; margin-top: 2px;">${
                    (item.category || '').toLowerCase().includes('minggu') || (item.category || '').toLowerCase().includes('weekly') || (item.category || '').toLowerCase().includes('pekan')
                      ? 'BATAS MINGGUAN (1x/MINGGU • S/D MINGGU)'
                      : (item.category || '').toLowerCase().includes('bulan') || (item.category || '').toLowerCase().includes('monthly')
                      ? 'BATAS BULANAN (1x/BULAN • AKHIR BULAN)'
                      : 'JADWAL HARIAN'
                  }</div>`
            }
            <div style="margin-top: 3px;">
              <span class="badge ${item.isTreeHandling ? 'badge-vendor' : item.timingType === 'pre_readiness' ? 'badge-urgent' : item.timingType === 'clock_out' ? 'badge-completed' : 'badge-low'}" style="font-size: 7.5px;">
                ${item.isTreeHandling ? 'Penanganan Pohon' : item.timingType === 'pre_readiness' ? 'Pre-Readiness (Pagi)' : item.timingType === 'clock_out' ? 'Clock-Out (Sore)' : 'Standar Rutin'}
              </span>
            </div>
          </td>
          <td style="vertical-align: top;">
            <span class="badge ${item.division === 'PLH' ? 'badge-internal' : 'badge-completed'}" style="font-size: 8px;">
              ${escapeHtml(item.division || 'OB')}
            </span>
            <div style="font-weight: 700; color: #0f172a; font-size: 9.5px; margin-top: 2px;">
              ${escapeHtml(item.unit)}
            </div>
            ${item.area ? `<div style="font-size: 8px; color: #047857; font-weight: 600;">${escapeHtml(item.area)}</div>` : ''}
          </td>
          <td style="vertical-align: top;">
            <div style="font-weight: 800; color: ${item.isDone ? '#0f172a' : item.isTreeHandling ? '#92400e' : '#b91c1c'}; font-size: 10px;">${escapeHtml(item.taskTitle)}</div>
            <div style="font-size: 8px; color: #64748b; margin-top: 2px;">
              Kategori: <strong>${escapeHtml(item.category)}</strong>
            </div>
          </td>
          <td style="vertical-align: top;">
            <div style="font-weight: 800; color: #0f172a; font-size: 9.5px;">${escapeHtml(item.userName)}</div>
            <div style="font-size: 8px; color: #64748b;">${item.userRole === 'kordinator' ? 'Kordinator Lapangan' : 'Staff Pelaksana'}</div>
          </td>
          <td style="vertical-align: top;">
            <div>
              <span class="badge ${
                item.isTreeHandling
                  ? 'badge-vendor'
                  : item.status === 'Tidak Dikerjakan'
                  ? 'badge-urgent'
                  : item.status === 'Selesai' && !item.isLate
                  ? 'badge-low'
                  : item.status === 'Terlambat' || item.isLate
                  ? 'badge-urgent'
                  : item.status === 'Dinas Luar'
                  ? 'badge-medium'
                  : 'badge-completed'
              }" style="font-size: 8px; ${
                item.isTreeHandling
                  ? 'background-color: #fef3c7; color: #92400e; border: 1px solid #f59e0b; font-weight: 800;'
                  : item.status === 'Tidak Dikerjakan'
                  ? 'background-color: #fee2e2; color: #991b1b; border: 1px solid #f87171; font-weight: 800;'
                  : ''
              }">
                ${
                  item.isTreeHandling
                    ? `⚠️ ${escapeHtml(item.status)}`
                    : item.status === 'Tidak Dikerjakan'
                    ? '❌ Tidak Dikerjakan'
                    : item.isLate
                    ? 'Selesai (Terlambat)'
                    : escapeHtml(item.status)
                }
              </span>
            </div>
            ${
              item.photoUrl
                ? `
              <div style="margin-top: 4px;">
                <img
                  src="${formatGoogleDriveImageUrl(item.photoUrl)}"
                  onerror="if(this.getAttribute('data-fid') && this.src.indexOf('thumbnail')===-1){this.src='https://drive.google.com/thumbnail?id='+this.getAttribute('data-fid')+'&sz=w600';}"
                  data-fid="${extractGoogleDriveFileId(item.photoUrl) || ''}"
                  style="height: 50px; width: 70px; object-fit: cover; border-radius: 4px; border: 1px solid #cbd5e1; background-color: #f1f5f9; display: block;"
                  alt="Foto Pengerjaan"
                />
                <a href="${getGoogleDriveViewLink(item.photoUrl)}" target="_blank" style="font-size: 7.5px; color: #0284c7; text-decoration: underline; display: block; margin-top: 2px; word-break: break-all; font-weight: 700;">🔗 Link Foto Drive</a>
              </div>
            `
                : `<div style="font-size: 7.5px; color: ${item.isDone ? '#94a3b8' : item.isTreeHandling ? '#b45309' : '#dc2626'}; font-style: italic; margin-top: 3px; font-weight: 600;">${item.isDone ? 'Tanpa foto bukti' : item.isTreeHandling ? 'Masuk antrean penanganan' : '(Tanpa Foto - Tidak Dikerjakan)'}</div>`
            }
          </td>
          <td style="vertical-align: top; font-size: 8.5px;">
            ${item.isTreeHandling ? `<div style="color: #92400e; font-weight: 600; font-style: italic;">${escapeHtml(item.notes || item.status)}</div>` : ''}
            ${!item.isTreeHandling && item.status === 'Tidak Dikerjakan' ? `<div style="color: #dc2626; font-weight: 600; font-style: italic;">${escapeHtml(item.notes)}</div>` : ''}
            ${item.isLate && item.lateReason ? `<div style="color: #b91c1c; font-style: italic;">"Alasan: ${escapeHtml(item.lateReason)}"</div>` : ''}
            ${item.notes && !item.isTreeHandling && item.status !== 'Tidak Dikerjakan' && !item.isLate ? `<div style="color: #334155; font-style: italic;">"${escapeHtml(item.notes)}"</div>` : ''}
            ${
              item.kordinatorScore
                ? `
              <div style="margin-top: 3px; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 3px; padding: 2px 4px; color: #065f46; font-size: 8px;">
                <strong>Nilai Kord:</strong> ${item.kordinatorScore}/10
                ${item.kordinatorNotes ? `<div>${escapeHtml(item.kordinatorNotes)}</div>` : ''}
              </div>
            `
                : ''
            }
            ${item.isDone && !item.notes && !item.lateReason && !item.kordinatorScore ? '<span style="color: #94a3b8;">-</span>' : ''}
          </td>
        </tr>
      `
              )
              .join('')
      }
    </tbody>
  </table>
`;

interface PlhAdhocStaffSummary {
  userName: string;
  area: string;
  totalCount: number;
  completedCount: number;
  inProgressCount: number;
  totalMinutes: number;
  taskTitles: string[];
}

interface PlhAdhocReportData {
  items: AdhocDailyTask[];
  staffCounts: PlhAdhocStaffSummary[];
  totalCount: number;
  completedCount: number;
  totalMinutes: number;
}

const cleanPlhAdhocTitle = (rawTitle?: string): string => {
  if (!rawTitle) return 'Pekerjaan Tambahan PLH';
  return rawTitle
    .replace(/^\[Tugas Tambahan PLH\]\s*/i, '')
    .replace(/\s*\((Area [^)]+)\)\s*$/i, '')
    .trim();
};

function buildPlhAdhocReportData(
  adhocTasksInput: AdhocDailyTask[] | undefined,
  taskLogsInput: TaskLog[] | undefined,
  users: User[] | undefined,
  options?: WorkOrderSummaryPdfOptions
): PlhAdhocReportData {
  const division = options?.division || 'Semua';
  if (division === 'OB') {
    return { items: [], staffCounts: [], totalCount: 0, completedCount: 0, totalMinutes: 0 };
  }

  const unitFilter = options?.unitFilter && options.unitFilter !== 'Semua' ? options.unitFilter.trim().toLowerCase() : null;
  const statusFilter = options?.statusFilter && options.statusFilter !== 'Semua' ? options.statusFilter : null;
  const staffNamesFilter =
    options?.staffNames && options.staffNames.length > 0
      ? options.staffNames.map((s) => s.trim().toLowerCase()).filter(Boolean)
      : options?.staffName && options.staffName !== 'Semua'
      ? [options.staffName.trim().toLowerCase()]
      : null;

  const isAllTime = options?.periodType === 'all' || (!options?.startDate && !options?.endDate);
  const startDate = options?.startDate || '';
  const endDate = options?.endDate || '';

  const userLookupById = new Map<string, User>();
  const userLookupByName = new Map<string, User>();
  (users || []).forEach((u) => {
    if (u.id) userLookupById.set(u.id, u);
    if (u.name) userLookupByName.set(u.name.trim().toLowerCase(), u);
  });

  // Gabungkan data lokal AdhocDailyTask + data TaskLogs_PLH (agar sinkron lintas perangkat / Sheets)
  const mergedMap = new Map<string, AdhocDailyTask>();
  const compositeKeys = new Set<string>();

  const registerTask = (entry: AdhocDailyTask) => {
    if ((entry.division || 'PLH') !== 'PLH') return;
    const normDate = normalizeDateString(entry.date) || normalizeDateString(entry.createdAt) || getJakartaDateString();
    const cleanTitle = cleanPlhAdhocTitle(entry.title);
    const compKey = `${normDate}::${(entry.userName || '').trim().toLowerCase()}::${cleanTitle.toLowerCase()}`;
    const existingById = mergedMap.get(entry.id);
    if (existingById) {
      mergedMap.set(entry.id, {
        ...existingById,
        photoUrl: existingById.drivePhotoUrl || existingById.photoUrl || entry.drivePhotoUrl || entry.photoUrl,
        drivePhotoUrl: existingById.drivePhotoUrl || entry.drivePhotoUrl,
        estimatedMinutes: existingById.estimatedMinutes || entry.estimatedMinutes || 30,
      });
      compositeKeys.add(compKey);
      return;
    }
    if (compositeKeys.has(compKey)) {
      return;
    }
    compositeKeys.add(compKey);
    mergedMap.set(entry.id, {
      ...entry,
      date: normDate,
      title: cleanTitle,
    });
  };

  (adhocTasksInput || []).forEach((a) => registerTask(a));

  (taskLogsInput || []).forEach((l) => {
    const idLower = (l.id || '').toLowerCase();
    const taskIdLower = (l.taskId || '').toLowerCase();
    const titleLower = (l.taskTitle || '').toLowerCase();
    const isAdhocLog =
      idLower.startsWith('tl-adhoc-') ||
      taskIdLower.startsWith('adhoc-') ||
      titleLower.includes('[tugas tambahan plh]') ||
      ((l.division || 'OB') === 'PLH' && (Boolean(l.isIncidental) || (l.category || '').toLowerCase() === 'insidental'));
    if (!isAdhocLog) return;

    const adhocId = l.taskId && l.taskId.startsWith('adhoc-')
      ? l.taskId
      : l.id.startsWith('tl-adhoc-')
      ? l.id.slice('tl-adhoc-'.length)
      : l.id;

    const uObj = userLookupById.get(l.userId) || userLookupByName.get((l.userName || '').trim().toLowerCase());
    registerTask({
      id: adhocId,
      date: normalizeDateString(l.date) || normalizeDateString(l.timestamp) || getJakartaDateString(),
      userId: l.userId || uObj?.id || '',
      userName: l.userName || uObj?.name || 'Petugas PLH',
      division: 'PLH',
      area: l.area || uObj?.assignedArea || uObj?.unit || 'Area PLH',
      title: cleanPlhAdhocTitle(l.taskTitle),
      notes: l.notes || '',
      estimatedMinutes: 30,
      photoUrl: l.photoUrl,
      drivePhotoUrl: l.photoUrl && l.photoUrl.startsWith('http') ? l.photoUrl : undefined,
      status: l.status === 'Selesai' || l.status === 'Dinas Luar' ? 'Selesai' : 'Sedang Dikerjakan',
      completedAt: l.status === 'Selesai' ? l.timestamp : undefined,
      createdAt: l.timestamp || new Date().toISOString(),
    });
  });

  const filteredItems = Array.from(mergedMap.values())
    .filter((t) => {
      const tDate = normalizeDateString(t.date) || normalizeDateString(t.createdAt);
      if (!isAllTime) {
        if (!tDate) return false;
        if (startDate && tDate < startDate) return false;
        if (endDate && tDate > endDate) return false;
      }

      const uObj = userLookupById.get(t.userId) || userLookupByName.get((t.userName || '').trim().toLowerCase());
      if (unitFilter) {
        const candidates = [t.area, uObj?.assignedArea, uObj?.unit]
          .map((v) => (v || '').trim().toLowerCase())
          .filter(Boolean);
        const matchesUnit = candidates.some(
          (c) => c === unitFilter || c === 'semua unit' || c.includes(unitFilter) || unitFilter.includes(c)
        );
        if (!matchesUnit) return false;
      }

      if (staffNamesFilter && staffNamesFilter.length > 0) {
        const pool = [t.userName, t.userId, uObj?.name, uObj?.username]
          .map((v) => (v || '').trim().toLowerCase())
          .filter(Boolean);
        const matchesStaff = staffNamesFilter.some((target) =>
          pool.some((p) => p === target || p.includes(target) || target.includes(p))
        );
        if (!matchesStaff) return false;
      }

      if (statusFilter) {
        if (statusFilter === 'Selesai' && t.status !== 'Selesai') return false;
        if (statusFilter === 'Tidak Dikerjakan') return false;
        if ((statusFilter === 'Terlambat' || statusFilter.startsWith('Terlambat_') || statusFilter === 'Dinas Luar')) {
          return false;
        }
      }

      return true;
    })
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });

  const staffMap = new Map<string, PlhAdhocStaffSummary>();
  filteredItems.forEach((t) => {
    const uObj = userLookupById.get(t.userId) || userLookupByName.get((t.userName || '').trim().toLowerCase());
    const displayName = uObj?.name || t.userName || 'Petugas PLH';
    const key = displayName.trim().toLowerCase();
    if (!staffMap.has(key)) {
      staffMap.set(key, {
        userName: displayName,
        area: t.area || uObj?.assignedArea || uObj?.unit || 'Area PLH',
        totalCount: 0,
        completedCount: 0,
        inProgressCount: 0,
        totalMinutes: 0,
        taskTitles: [],
      });
    }
    const entry = staffMap.get(key)!;
    entry.totalCount += 1;
    if (t.status === 'Selesai') entry.completedCount += 1;
    else entry.inProgressCount += 1;
    entry.totalMinutes += Number(t.estimatedMinutes) || 30;
    const titleLabel = `${t.title} (${formatJakartaDisplayDate(t.date)})`;
    entry.taskTitles.push(titleLabel);
  });

  const staffCounts = Array.from(staffMap.values()).sort((a, b) => {
    if (b.totalCount !== a.totalCount) return b.totalCount - a.totalCount;
    return a.userName.localeCompare(b.userName);
  });

  return {
    items: filteredItems,
    staffCounts,
    totalCount: filteredItems.length,
    completedCount: filteredItems.filter((t) => t.status === 'Selesai').length,
    totalMinutes: filteredItems.reduce((sum, t) => sum + (Number(t.estimatedMinutes) || 30), 0),
  };
}

const renderPlhAdhocSectionHtml = (
  data: PlhAdhocReportData,
  periodText: string,
  sectionPrefix = ''
): string => {
  const headingText = sectionPrefix
    ? `${sectionPrefix} REKAP PEKERJAAN TAMBAHAN PLH & FREKUENSI DILAKUKAN (${data.totalCount} KALI)`
    : `REKAP PEKERJAAN TAMBAHAN HARIAN / MANDIRI PLH (${data.totalCount} KALI DILAKUKAN)`;

  return `
    <div style="margin-top: 16px;">
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; flex-wrap: wrap; gap: 6px;">
        <h4 style="font-size: 11px; font-weight: 800; color: #0f172a; margin: 0; text-transform: uppercase; border-left: 4px solid #047857; padding-left: 8px;">
          ${headingText}
        </h4>
        <span style="font-size: 9px; font-weight: 800; color: #065f46; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 4px; padding: 2px 7px;">
          Total: ${data.totalCount} Kali Dilakukan • ${data.staffCounts.length} Petugas PLH • ${data.totalMinutes} Menit (${escapeHtml(periodText)})
        </span>
      </div>

      ${
        data.totalCount === 0
          ? `<div style="padding: 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; color: #64748b; text-align: center; font-size: 9.5px;">
               Belum ada catatan Input Pekerjaan Tambahan PLH pada rentang waktu yang dipilih (${escapeHtml(periodText)}).
             </div>`
          : `
        <div style="font-size: 9.5px; font-weight: 800; color: #065f46; margin: 6px 0 4px 0;">
          1. Rekap Jumlah / Frekuensi Pekerjaan Tambahan Per Petugas PLH
        </div>
        <table>
          <thead>
            <tr>
              <th style="width: 5%;">No</th>
              <th style="width: 22%;">Nama Petugas PLH</th>
              <th style="width: 15%;">Area Kerja PLH</th>
              <th style="width: 14%; text-align: center;">Berapa Kali Dilakukan</th>
              <th style="width: 12%; text-align: center;">Status</th>
              <th style="width: 10%; text-align: center;">Total Durasi</th>
              <th style="width: 22%;">Pekerjaan Tambahan yang Dikerjakan</th>
            </tr>
          </thead>
          <tbody>
            ${data.staffCounts
              .map(
                (st, idx) => `
              <tr>
                <td style="text-align: center; font-weight: 700; vertical-align: top;">${idx + 1}</td>
                <td style="vertical-align: top; font-weight: 800; color: #0f172a;">${escapeHtml(st.userName)}</td>
                <td style="vertical-align: top; font-weight: 600; color: #047857;">${escapeHtml(st.area)}</td>
                <td style="text-align: center; vertical-align: top;">
                  <span style="display: inline-block; background: #ecfdf5; color: #047857; border: 1px solid #6ee7b7; border-radius: 999px; padding: 2px 8px; font-weight: 900; font-size: 9.5px;">
                    ${st.totalCount} Kali
                  </span>
                </td>
                <td style="text-align: center; vertical-align: top; font-size: 8.5px;">
                  <span style="color: #047857; font-weight: 700;">${st.completedCount} Selesai</span>
                  ${st.inProgressCount > 0 ? `<div style="color: #b45309; font-weight: 600;">${st.inProgressCount} Proses</div>` : ''}
                </td>
                <td style="text-align: center; vertical-align: top; font-weight: 700; color: #334155;">${st.totalMinutes} mnt</td>
                <td style="vertical-align: top; font-size: 8px; color: #334155;">
                  ${st.taskTitles.map((tt) => `<div>• ${escapeHtml(tt)}</div>`).join('')}
                </td>
              </tr>
            `
              )
              .join('')}
            <tr style="background-color: #f0fdf4; font-weight: 800;">
              <td colspan="3" style="text-align: right; text-transform: uppercase; font-size: 9px; color: #065f46;">TOTAL PEKERJAAN TAMBAHAN PLH (${escapeHtml(periodText)}):</td>
              <td style="text-align: center; color: #047857; font-size: 10.5px;">${data.totalCount} Kali</td>
              <td style="text-align: center; color: #047857;">${data.completedCount} Selesai</td>
              <td style="text-align: center; color: #065f46;">${data.totalMinutes} mnt</td>
              <td style="font-size: 8px; color: #065f46;">${data.staffCounts.length} Petugas PLH aktif inisiatif</td>
            </tr>
          </tbody>
        </table>

        <div style="font-size: 9.5px; font-weight: 800; color: #334155; margin: 10px 0 4px 0;">
          2. Detail Rincian Input Pekerjaan Tambahan PLH (${data.items.length} Catatan)
        </div>
        <table>
          <thead>
            <tr>
              <th style="width: 4%;">No</th>
              <th style="width: 14%;">Tanggal & Jam</th>
              <th style="width: 19%;">Petugas & Area PLH</th>
              <th style="width: 27%;">Judul Pekerjaan Tambahan</th>
              <th style="width: 18%;">Status & Foto Bukti (Drive)</th>
              <th style="width: 18%;">Catatan Pelaksanaan</th>
            </tr>
          </thead>
          <tbody>
            ${data.items
              .map((item, idx) => {
                const photo = item.drivePhotoUrl || item.photoUrl;
                const timeStr = item.createdAt
                  ? `${new Date(item.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB`
                  : '';
                return `
              <tr>
                <td style="text-align: center; font-weight: 700; vertical-align: top;">${idx + 1}</td>
                <td style="vertical-align: top;">
                  <div style="font-weight: 800; color: #0f172a; font-size: 9px;">${formatJakartaDisplayDate(item.date)}</div>
                  ${timeStr ? `<div style="font-size: 8px; color: #64748b; font-family: monospace;">${timeStr}</div>` : ''}
                </td>
                <td style="vertical-align: top;">
                  <div style="font-weight: 800; color: #0f172a;">${escapeHtml(item.userName)}</div>
                  <div style="font-size: 8px; color: #047857; font-weight: 700;">${escapeHtml(item.area || 'Area PLH')}</div>
                </td>
                <td style="vertical-align: top;">
                  <div style="font-weight: 800; color: #0f172a;">${escapeHtml(item.title)}</div>
                  <div style="font-size: 8px; color: #64748b; margin-top: 2px;">Durasi: <strong>${item.estimatedMinutes || 30} Menit</strong></div>
                </td>
                <td style="vertical-align: top;">
                  <span class="badge ${item.status === 'Selesai' ? 'badge-low' : 'badge-medium'}" style="font-size: 7.5px;">
                    ${escapeHtml(item.status)}
                  </span>
                  ${
                    photo
                      ? `<div style="margin-top: 4px;">
                           <img src="${formatGoogleDriveImageUrl(photo)}" style="height: 44px; width: 64px; object-fit: cover; border-radius: 4px; border: 1px solid #cbd5e1; display: block;" alt="Foto Pekerjaan Tambahan" />
                           ${photo.startsWith('http') ? `<a href="${getGoogleDriveViewLink(photo)}" target="_blank" style="font-size: 7.5px; color: #0284c7; text-decoration: underline; display: block; margin-top: 2px; font-weight: 700;">🔗 Link Foto Drive</a>` : ''}
                         </div>`
                      : `<div style="font-size: 7.5px; color: #94a3b8; font-style: italic; margin-top: 3px;">Tanpa foto</div>`
                  }
                </td>
                <td style="vertical-align: top; font-size: 8.5px; color: #334155; font-style: italic;">
                  ${item.notes ? `"${escapeHtml(item.notes)}"` : '<span style="color: #94a3b8;">-</span>'}
                </td>
              </tr>
            `;
              })
              .join('')}
          </tbody>
        </table>
      `
      }
    </div>
  `;
};

/**
 * 4. Unduh / Cetak Rekapitulasi Work Order Tugas Harian Resmi untuk Seluruh OB & PLH
 * Mendukung filter harian, mingguan, bulanan, semua waktu, divisi (OB / PLH / Semua), multi-petugas, status, dan menampilkan bukti foto live pengerjaan
 */
export const generateWorkOrderSummaryPdf = (
  taskLogs: TaskLog[],
  masterTasks: MasterTask[],
  jobBarengList: JobBareng[],
  users: User[],
  options?: WorkOrderSummaryPdfOptions
): string => {
  const division = options?.division || 'Semua';
  const divisionText =
    division === 'OB'
      ? 'OB & OG (OFFICE BOY & OFFICE GIRL)'
      : division === 'PLH'
      ? 'PLH (PEMELIHARAAN LINGKUNGAN HIDUP)'
      : 'SELURUH DIVISI FM (OB & OG & PLH)';

  const docNumber = `SPK-WO-${division === 'OB' ? 'OB-OG' : division.toUpperCase()}-${getJakartaDateString().replace(/-/g, '')}`;

  const {
    displayedItems,
    totalAssigned,
    finishedTasks,
    notDoneTasks,
    percentDone,
    percentNotDone,
    withPhotos,
    uniqueStaff,
    periodText,
  } = buildWorkOrderReportData(taskLogs, masterTasks, users, options);

  const plhAdhocData = buildPlhAdhocReportData(options?.adhocTasks, taskLogs, users, options);
  const docHeading = options?.title || 'REKAP REALISASI WORK ORDER TUGAS';

  return `
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8">
      <title>${docHeading} - Divisi ${division === 'OB' ? 'OB & OG' : division}</title>
      ${getPrintStyles()}
    </head>
    <body>
      ${getLazuardiLetterhead(divisionText, docHeading, docNumber)}

      <!-- Meta Summary Box -->
      <div class="meta-box">
        <div class="meta-grid">
          <div class="meta-item">
            <span class="meta-label">Divisi Sasaran:</span>
            <span class="meta-value" style="color: #047857; font-size: 11.5px; font-weight: 800;">${divisionText}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Periode Tanggal / Waktu:</span>
            <span class="meta-value" style="color: #0284c7; font-weight: 700;">${periodText}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Total Beban Tugas:</span>
            <span class="meta-value" style="font-weight: 800; color: #0f172a;">${totalAssigned} Tugas (${finishedTasks} Selesai, ${notDoneTasks} Tidak Dikerjakan)</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Staf Petugas Terdata:</span>
            <span class="meta-value">${uniqueStaff.length} Petugas (${uniqueStaff.slice(0, 3).join(', ')}${uniqueStaff.length > 3 ? '...' : ''})</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Persentase Realisasi Pengerjaan:</span>
            <span class="meta-value" style="color: ${percentDone >= 80 ? '#047857' : '#dc2626'}; font-weight: 800; font-size: 12.5px;">
              ${percentDone}% Selesai (${percentNotDone}% Tidak Dikerjakan)
            </span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Dokumentasi Foto Bukti (Drive):</span>
            <span class="meta-value">${withPhotos} Tugas Terlampir Foto Bukti Google Drive</span>
          </div>
          ${
            division !== 'OB' && plhAdhocData.totalCount > 0
              ? `<div class="meta-item" style="grid-column: span 2;">
                   <span class="meta-label">Input Pekerjaan Tambahan PLH (Mandiri):</span>
                   <span class="meta-value" style="color: #047857; font-weight: 800;">${plhAdhocData.totalCount} Kali Dilakukan oleh ${plhAdhocData.staffCounts.length} Petugas PLH (${plhAdhocData.totalMinutes} Menit)</span>
                 </div>`
              : ''
          }
        </div>
      </div>

      <h4 style="font-size: 11px; font-weight: 800; color: #0f172a; margin: 14px 0 8px 0; text-transform: uppercase;">
        RINCIAN REALISASI PELAKSANAAN WORK ORDER & TUGAS HARIAN
      </h4>

      ${renderWorkOrderTableHtml(displayedItems)}

      ${division !== 'OB' && plhAdhocData.totalCount > 0 ? renderPlhAdhocSectionHtml(plhAdhocData, periodText) : ''}

      ${division === 'PLH' || division === 'Semua' ? getPlhStatusExplanationBlock() : ''}

      <!-- Tanda Tangan Resmi Yayasan Lazuardi FM -->
      <div class="signature-grid" style="grid-template-columns: repeat(3, 1fr); margin-top: 35px;">
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">PERWAKILAN TIM PETUGAS</div>
          <div class="signature-box">
            <strong>${uniqueStaff[0] || 'Staff Pelaksana'}</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Tim Pelaksana FM</span>
          </div>
        </div>
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">
            ${division === 'PLH' ? 'KORDINATOR DIVISI PLH' : division === 'OB' ? 'KORDINATOR DIVISI OB & OG' : 'KORDINATOR LAPANGAN FM'}
          </div>
          <div class="signature-box">
            <strong>${division === 'PLH' ? 'Rahmat Hidayat' : division === 'OB' ? 'Lili Ariyanto' : 'Lili Ariyanto / Rahmat Hidayat'}</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Kordinator Lapangan FM</span>
          </div>
        </div>
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">KEPALA BAGIAN FM</div>
          <div class="signature-box">
            <strong>Alpian</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Kepala Bagian Facility Management</span>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;
};

/**
 * 5. GENERATOR PDF CUSTOM ADMIN TERPADU (Modular Multi-Bagian)
 * Admin dapat memilih bagian apa saja yang ingin dicetak dalam 1 dokumen PDF resmi:
 * - Ringkasan Eksekutif & KPI
 * - Rata-rata & Rekap Nilai Kordinator (& Kepala Unit / Akumulasi)
 * - Rincian Rata-rata Nilai 15 Kriteria OB & 4 Kriteria PLH
 * - Work Order Tugas (Harian/Mingguan/Bulanan + Foto Drive)
 * - Job Bareng & Tugas Insidental
 * - Inspeksi Silang (Peer Inspection)
 * - Rekap Dinas Luar
 * - Monitoring Pemeliharaan Pohon PLH
 */
export const generateAdminCustomReportPdf = (options: ComprehensiveAdminPdfOptions): string => {
  const sections: AdminPdfSectionKey[] =
    options.sections && options.sections.length > 0 ? options.sections : ['work_order'];
  const sectionSet = new Set<AdminPdfSectionKey>(sections);

  const division = options.division || 'Semua';
  const divisionText =
    division === 'OB'
      ? 'OB & OG (OFFICE BOY & OFFICE GIRL)'
      : division === 'PLH'
      ? 'PLH (PEMELIHARAAN LINGKUNGAN HIDUP)'
      : 'SELURUH DIVISI FM (OB & OG & PLH)';

  const unitFilter = options.unitFilter && options.unitFilter !== 'Semua' ? options.unitFilter : null;
  const staffNamesFilter =
    options.staffNames && options.staffNames.length > 0
      ? options.staffNames.map((s) => s.trim().toLowerCase()).filter(Boolean)
      : options.staffName && options.staffName !== 'Semua'
      ? [options.staffName.trim().toLowerCase()]
      : null;

  const userLookupById = new Map<string, User>();
  const userLookupByName = new Map<string, User>();
  (options.users || []).forEach((u) => {
    if (u.id) userLookupById.set(u.id, u);
    if (u.name) userLookupByName.set(u.name.trim().toLowerCase(), u);
  });

  const matchesStaffName = (candidateName?: string, candidateId?: string): boolean => {
    if (!staffNamesFilter || staffNamesFilter.length === 0) return true;
    const uObj = (candidateId ? userLookupById.get(candidateId) : undefined) ||
      (candidateName ? userLookupByName.get(candidateName.trim().toLowerCase()) : undefined);
    const pool = [candidateName, candidateId, uObj?.name, uObj?.username]
      .map((v) => (v || '').trim().toLowerCase())
      .filter(Boolean);
    if (pool.length === 0) return false;
    return staffNamesFilter.some((target) =>
      pool.some((p) => p === target || p.includes(target) || target.includes(p))
    );
  };

  const matchesUnitAndDivision = (
    itemDivision?: string,
    itemUnit?: string,
    candidateUserName?: string,
    candidateUserId?: string,
    itemArea?: string
  ): boolean => {
    const uObj = (candidateUserId ? userLookupById.get(candidateUserId) : undefined) ||
      (candidateUserName ? userLookupByName.get(candidateUserName.trim().toLowerCase()) : undefined);

    if (division !== 'Semua') {
      const resolvedDiv = itemDivision && itemDivision !== 'Semua' ? itemDivision : uObj?.division || 'OB';
      if (resolvedDiv !== division && itemDivision !== 'Semua') return false;
    }

    if (unitFilter) {
      const normFilter = unitFilter.trim().toLowerCase();
      const candidates = [itemUnit, itemArea, uObj?.unit, uObj?.assignedArea]
        .map((v) => (v || '').trim().toLowerCase())
        .filter(Boolean);
      const matches = candidates.some(
        (c) => c === normFilter || c === 'semua unit' || c.includes(normFilter) || normFilter.includes(c)
      );
      if (!matches) return false;
    }

    return true;
  };

  // Date bounds setup
  const isAllTime = options.periodType === 'all' || (!options.startDate && !options.endDate);
  const startDate = options.startDate || '';
  const endDate = options.endDate || '';
  const isDateInBounds = (rawDate?: string): boolean => {
    if (isAllTime) return true;
    const norm = normalizeDateString(rawDate);
    if (!norm) return false;
    if (startDate && norm < startDate) return false;
    if (endDate && norm > endDate) return false;
    return true;
  };

  // 1. Build Work Order Data (needed if work_order or ringkasan_kpi selected)
  const woData = buildWorkOrderReportData(
    options.taskLogs || [],
    options.masterTasks || [],
    options.users || [],
    options
  );

  // 2. Filter Weekly Scores (Nilai Kordinator & Kepala Unit)
  const filteredScores = (options.weeklyScores || [])
    .filter((w) => {
      if (!matchesUnitAndDivision(w.division, w.unit, w.userName, w.userId)) return false;
      if (!matchesStaffName(w.userName, w.userId)) return false;
      const scoreDate =
        normalizeDateString(w.saturdayDate) ||
        normalizeDateString(w.timestamp) ||
        normalizeDateString(w.dateRange);
      if (!isDateInBounds(scoreDate)) return false;
      return true;
    })
    .sort((a, b) => {
      const da = normalizeDateString(a.saturdayDate) || normalizeDateString(a.timestamp) || '';
      const db = normalizeDateString(b.saturdayDate) || normalizeDateString(b.timestamp) || '';
      if (da !== db) return db.localeCompare(da);
      return (a.userName || '').localeCompare(b.userName || '');
    });

  // Aggregate per-staff averages for Nilai Kordinator / Kepala Unit / Akumulasi
  interface StaffScoreSummary {
    userKey: string;
    userName: string;
    division: string;
    unit: string;
    evalCount: number;
    kordScores: number[];
    kuScores: number[];
    finalScores: number[];
    latestDate: string;
    latestNotes: string;
  }

  const staffScoreMap = new Map<string, StaffScoreSummary>();
  filteredScores.forEach((ws) => {
    const key = (ws.userName || ws.userId || 'Petugas').trim().toLowerCase();
    const uObj = userLookupById.get(ws.userId) || userLookupByName.get((ws.userName || '').trim().toLowerCase());
    const resolvedDiv = ws.division || uObj?.division || (ws.evaluationType === 'PLH_4' ? 'PLH' : 'OB');
    const resolvedUnit = ws.unit || uObj?.assignedArea || uObj?.unit || '-';

    if (!staffScoreMap.has(key)) {
      staffScoreMap.set(key, {
        userKey: key,
        userName: ws.userName || uObj?.name || 'Petugas',
        division: resolvedDiv,
        unit: resolvedUnit,
        evalCount: 0,
        kordScores: [],
        kuScores: [],
        finalScores: [],
        latestDate: '',
        latestNotes: '',
      });
    }
    const entry = staffScoreMap.get(key)!;
    entry.evalCount += 1;

    const kordVal =
      typeof ws.kordinatorScore === 'number' && !isNaN(ws.kordinatorScore)
        ? ws.kordinatorScore
        : ws.evaluatorRole !== 'kepala_unit' && typeof ws.score === 'number' && !isNaN(ws.score)
        ? ws.score
        : undefined;
    if (kordVal !== undefined) entry.kordScores.push(kordVal);

    if (typeof ws.kepalaUnitScore === 'number' && !isNaN(ws.kepalaUnitScore)) {
      entry.kuScores.push(ws.kepalaUnitScore);
    }

    const finalVal =
      typeof ws.accumulatedScore === 'number' && !isNaN(ws.accumulatedScore)
        ? ws.accumulatedScore
        : typeof ws.score === 'number' && !isNaN(ws.score)
        ? ws.score
        : kordVal ?? ws.kepalaUnitScore;
    if (finalVal !== undefined) entry.finalScores.push(finalVal);

    const sDate = normalizeDateString(ws.saturdayDate) || normalizeDateString(ws.timestamp) || '';
    if (!entry.latestDate || sDate >= entry.latestDate) {
      entry.latestDate = sDate;
      entry.latestNotes = ws.kordinatorNotes || ws.kepalaUnitNotes || ws.notes || entry.latestNotes;
    }
  });

  const staffScoreSummaries = Array.from(staffScoreMap.values()).sort((a, b) => {
    const avgA = a.finalScores.length > 0 ? a.finalScores.reduce((s, v) => s + v, 0) / a.finalScores.length : 0;
    const avgB = b.finalScores.length > 0 ? b.finalScores.reduce((s, v) => s + v, 0) / b.finalScores.length : 0;
    if (avgB !== avgA) return avgB - avgA;
    return a.userName.localeCompare(b.userName);
  });

  const allKordVals = filteredScores
    .map((w) =>
      typeof w.kordinatorScore === 'number'
        ? w.kordinatorScore
        : w.evaluatorRole !== 'kepala_unit'
        ? w.score
        : undefined
    )
    .filter((v): v is number => typeof v === 'number' && !isNaN(v));
  const allKuVals = filteredScores
    .map((w) => w.kepalaUnitScore)
    .filter((v): v is number => typeof v === 'number' && !isNaN(v));
  const allFinalVals = filteredScores
    .map((w) => w.accumulatedScore ?? w.score)
    .filter((v): v is number => typeof v === 'number' && !isNaN(v));

  const avgTeamKord = allKordVals.length > 0 ? allKordVals.reduce((s, v) => s + v, 0) / allKordVals.length : null;
  const avgTeamKu = allKuVals.length > 0 ? allKuVals.reduce((s, v) => s + v, 0) / allKuVals.length : null;
  const avgTeamFinal = allFinalVals.length > 0 ? allFinalVals.reduce((s, v) => s + v, 0) / allFinalVals.length : null;

  const getPredikatInfo = (scoreVal: number) => {
    if (scoreVal >= 3.5) return { label: 'Sangat Baik', badge: 'badge-low' };
    if (scoreVal >= 3.0) return { label: 'Baik (Sesuai Standar)', badge: 'badge-completed' };
    if (scoreVal >= 2.5) return { label: 'Cukup', badge: 'badge-medium' };
    return { label: 'Perlu Pembinaan', badge: 'badge-urgent' };
  };

  // 3. Filter Job Bareng & Tugas Insidental
  const filteredJobBareng = (options.jobBarengList || [])
    .filter((jb) => {
      if (division !== 'Semua' && jb.division && jb.division !== 'Semua' && jb.division !== division) return false;
      if (unitFilter && jb.targetUnit && jb.targetUnit !== 'Semua Unit') {
        const normU = unitFilter.trim().toLowerCase();
        const tU = jb.targetUnit.trim().toLowerCase();
        const tA = (jb.targetArea || '').trim().toLowerCase();
        if (!tU.includes(normU) && !normU.includes(tU) && !tA.includes(normU)) return false;
      }
      if (!isDateInBounds(jb.date || jb.createdAt)) return false;
      if (staffNamesFilter && staffNamesFilter.length > 0) {
        const people = [
          ...(jb.assignedUserNames || []),
          ...(jb.participantNames || []),
          ...(jb.completedUserNames || []),
        ].map((n) => n.toLowerCase());
        const matched = people.length === 0 || staffNamesFilter.some((st) => people.some((p) => p.includes(st) || st.includes(p)));
        if (!matched) return false;
      }
      return true;
    })
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  // 4. Filter Peer Inspections
  const filteredPeerInspections = (options.peerInspections || [])
    .filter((pi) => {
      if (!matchesUnitAndDivision(pi.division, pi.targetUnit, pi.targetUserName, pi.targetUserId, pi.area)) {
        return false;
      }
      if (staffNamesFilter && staffNamesFilter.length > 0) {
        const matchTarget = matchesStaffName(pi.targetUserName, pi.targetUserId);
        const matchInsp = matchesStaffName(pi.inspectorName, pi.inspectorId);
        if (!matchTarget && !matchInsp) return false;
      }
      if (!isDateInBounds(pi.date || pi.timestamp)) return false;
      return true;
    })
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  // 5. Filter Dinas Requests
  const filteredDinas = (options.dinasRequests || [])
    .filter((dr) => {
      if (!matchesUnitAndDivision(dr.division, dr.unit, dr.userName, dr.userId)) return false;
      if (!matchesStaffName(dr.userName, dr.userId)) return false;
      if (!isDateInBounds(dr.date || dr.createdAt)) return false;
      return true;
    })
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  // 6. Filter Tree Work Orders (PLH)
  // Khusus laporan mingguan: pohon yang perlu penanganan tidak dimasukkan ke laporan mingguan
  const filteredTrees = (options.treeWorkOrders || [])
    .filter((t) => {
      if (division === 'OB') return false;
      if (options.periodType === 'weekly' && isTreeUnderTreatment(t)) return false;
      if (unitFilter) {
        const normU = unitFilter.trim().toLowerCase();
        const tArea = (t.area || '').trim().toLowerCase();
        if (!tArea.includes(normU) && !normU.includes(tArea)) return false;
      }
      if (staffNamesFilter && staffNamesFilter.length > 0) {
        const matched =
          matchesStaffName(t.assignedStaffName) ||
          matchesStaffName(t.lastCheckedByName) ||
          matchesStaffName(t.handledByName) ||
          matchesStaffName(t.reportedByName);
        if (!matched) return false;
      }
      return true;
    });

  // 7. Filter Pekerjaan Tambahan PLH (Input Mandiri / Harian PLH) + hitung frekuensi berapa kali dilakukan
  const plhAdhocData = buildPlhAdhocReportData(options.adhocTasks, options.taskLogs, options.users, options);

  // Determine smart document title based on selected sections
  const sectionLabelsMap: Record<AdminPdfSectionKey, string> = {
    ringkasan_kpi: 'Ringkasan KPI',
    nilai_kordinator: 'Rata-rata Nilai Kordinator',
    sop_kriteria: 'Kriteria SOP (15 OB / 4 PLH)',
    work_order: 'Work Order Tugas',
    job_bareng: 'Job Bareng & Insidental',
    inspeksi_silang: 'Inspeksi Silang',
    dinas_luar: 'Pengajuan Dinas Luar',
    pohon_plh: 'Monitoring Pohon PLH',
    pekerjaan_tambahan_plh: 'Pekerjaan Tambahan PLH',
  };

  let docHeading = options.title || '';
  if (!docHeading) {
    if (sections.length === 1 && sections[0] === 'nilai_kordinator') {
      docHeading = 'REKAPITULASI & RATA-RATA NILAI KORDINATOR';
    } else if (sections.length === 1 && sections[0] === 'job_bareng') {
      docHeading = 'LAPORAN REKAP JOB BARENG & TUGAS INSIDENTAL';
    } else if (sections.length === 1 && sections[0] === 'work_order') {
      docHeading = 'REKAP REALISASI WORK ORDER TUGAS';
    } else if (sections.length === 1 && sections[0] === 'inspeksi_silang') {
      docHeading = 'LAPORAN HASIL INSPEKSI SILANG (PEER INSPECTION)';
    } else if (sections.length === 1 && sections[0] === 'dinas_luar') {
      docHeading = 'REKAPITULASI PENGAJUAN & PERSETUJUAN DINAS LUAR';
    } else if (sections.length === 1 && sections[0] === 'pekerjaan_tambahan_plh') {
      docHeading = 'REKAP INPUT PEKERJAAN TAMBAHAN PLH';
    } else if (
      sections.every((s) => s === 'ringkasan_kpi' || s === 'nilai_kordinator' || s === 'sop_kriteria')
    ) {
      docHeading = 'LAPORAN EVALUASI & RATA-RATA NILAI KORDINATOR';
    } else {
      docHeading = 'LAPORAN TERPADU FACILITY MANAGEMENT (ADMIN)';
    }
  }

  const docNumber = `RPT-ADM-${division === 'OB' ? 'OB-OG' : division.toUpperCase()}-${getJakartaDateString().replace(/-/g, '')}`;
  const selectedStaffSummary =
    options.staffNames && options.staffNames.length > 0
      ? options.staffNames.length <= 3
        ? options.staffNames.join(', ')
        : `${options.staffNames.length} Petugas Terpilih`
      : options.staffName && options.staffName !== 'Semua'
      ? options.staffName
      : 'Semua Petugas Sesuai Filter';

  let sectionIndex = 0;
  const nextSectionLetter = () => String.fromCharCode(65 + sectionIndex++);

  const partsHtml: string[] = [];

  // SECTION: Ringkasan Eksekutif & KPI
  if (sectionSet.has('ringkasan_kpi')) {
    const secCode = nextSectionLetter();
    const completedJb = filteredJobBareng.filter((j) => j.status === 'Selesai').length;
    const approvedDinas = filteredDinas.filter((d) => d.status === 'Disetujui').length;
    const okInspections = filteredPeerInspections.filter((p) => p.status !== 'Ada Temuan / Perlu Perbaikan').length;

    partsHtml.push(`
      <div style="margin-top: 14px; page-break-inside: avoid;">
        <h4 style="font-size: 11px; font-weight: 800; color: #0f172a; margin: 0 0 8px 0; text-transform: uppercase; border-left: 4px solid #047857; padding-left: 8px;">
          ${secCode}. RINGKASAN EKSEKUTIF & INDIKATOR KINERJA (KPI)
        </h4>
        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px;">
          <div style="background: #f0fdf4; border: 1px solid #86efac; border-radius: 8px; padding: 8px 10px;">
            <div style="font-size: 8.5px; color: #166534; font-weight: 700; text-transform: uppercase;">Realisasi Work Order</div>
            <div style="font-size: 18px; font-weight: 900; color: #047857; margin-top: 2px;">${woData.percentDone}%</div>
            <div style="font-size: 8px; color: #475569;">${woData.finishedTasks} Selesai / ${woData.totalAssigned} Tugas</div>
          </div>
          <div style="background: #eff6ff; border: 1px solid #93c5fd; border-radius: 8px; padding: 8px 10px;">
            <div style="font-size: 8.5px; color: #1e40af; font-weight: 700; text-transform: uppercase;">Rata-rata Nilai Kordinator</div>
            <div style="font-size: 18px; font-weight: 900; color: #1d4ed8; margin-top: 2px;">${avgTeamKord !== null ? avgTeamKord.toFixed(2) : '—'} <span style="font-size: 10px; font-weight: 600;">/ 4.00</span></div>
            <div style="font-size: 8px; color: #475569;">${filteredScores.length} Penilaian Tercatat</div>
          </div>
          <div style="background: #fffbeb; border: 1px solid #fcd34d; border-radius: 8px; padding: 8px 10px;">
            <div style="font-size: 8.5px; color: #92400e; font-weight: 700; text-transform: uppercase;">Job Bareng & Tambahan PLH</div>
            <div style="font-size: 18px; font-weight: 900; color: #b45309; margin-top: 2px;">${filteredJobBareng.length}${division !== 'OB' && plhAdhocData.totalCount > 0 ? ` + ${plhAdhocData.totalCount}x` : ''}</div>
            <div style="font-size: 8px; color: #475569;">${completedJb} JB Selesai${division !== 'OB' && plhAdhocData.totalCount > 0 ? ` • ${plhAdhocData.totalCount} Kali Tambahan PLH` : ''}</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px;">
            <div style="font-size: 8.5px; color: #334155; font-weight: 700; text-transform: uppercase;">Inspeksi & Dinas Luar</div>
            <div style="font-size: 14px; font-weight: 900; color: #0f172a; margin-top: 4px;">${filteredPeerInspections.length} Insp • ${approvedDinas} Dinas</div>
            <div style="font-size: 8px; color: #475569;">${okInspections} Inspeksi Sesuai Standar</div>
          </div>
        </div>
      </div>
    `);
  }

  // SECTION: Rata-rata & Rekap Nilai Kordinator
  if (sectionSet.has('nilai_kordinator')) {
    const secCode = nextSectionLetter();
    const overallPred = avgTeamFinal !== null ? getPredikatInfo(avgTeamFinal) : null;

    partsHtml.push(`
      <div style="margin-top: 16px;">
        <h4 style="font-size: 11px; font-weight: 800; color: #0f172a; margin: 0 0 8px 0; text-transform: uppercase; border-left: 4px solid #1d4ed8; padding-left: 8px;">
          ${secCode}. REKAPITULASI & RATA-RATA NILAI KORDINATOR (SKALA 1.00 - 4.00)
        </h4>

        <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 10px; page-break-inside: avoid;">
          <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 6px; padding: 8px 10px;">
            <div style="font-size: 8.5px; font-weight: 700; color: #1e40af;">RATA-RATA NILAI KORDINATOR</div>
            <div style="font-size: 16px; font-weight: 900; color: #1d4ed8;">${avgTeamKord !== null ? avgTeamKord.toFixed(2) : 'Belum Ada Data'}</div>
            <div style="font-size: 8px; color: #475569;">Dari ${allKordVals.length} input nilai kordinator</div>
          </div>
          <div style="background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 6px; padding: 8px 10px;">
            <div style="font-size: 8.5px; font-weight: 700; color: #3730a3;">RATA-RATA NILAI KEPALA UNIT</div>
            <div style="font-size: 16px; font-weight: 900; color: #4338ca;">${avgTeamKu !== null ? avgTeamKu.toFixed(2) : 'Belum Ada Data'}</div>
            <div style="font-size: 8px; color: #475569;">Dari ${allKuVals.length} input nilai kepala unit</div>
          </div>
          <div style="background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 6px; padding: 8px 10px;">
            <div style="font-size: 8.5px; font-weight: 700; color: #065f46;">RATA-RATA AKUMULASI AKHIR</div>
            <div style="font-size: 16px; font-weight: 900; color: #047857;">
              ${avgTeamFinal !== null ? avgTeamFinal.toFixed(2) : '—'}
              ${overallPred ? `<span class="badge ${overallPred.badge}" style="font-size: 7.5px; margin-left: 4px; vertical-align: middle;">${overallPred.label}</span>` : ''}
            </div>
            <div style="font-size: 8px; color: #475569;">Total ${staffScoreSummaries.length} petugas dinilai</div>
          </div>
        </div>

        <div style="font-size: 9.5px; font-weight: 800; color: #334155; margin: 6px 0 4px 0;">
          1. Ringkasan Rata-Rata Nilai Per Petugas
        </div>
        <table>
          <thead>
            <tr>
              <th style="width: 4%;">No</th>
              <th style="width: 22%;">Nama Petugas</th>
              <th style="width: 14%;">Divisi & Unit / Area</th>
              <th style="width: 9%; text-align: center;">Jml Evaluasi</th>
              <th style="width: 13%; text-align: center;">Rata-rata Kordinator</th>
              <th style="width: 13%; text-align: center;">Rata-rata Kepala Unit</th>
              <th style="width: 13%; text-align: center;">Rata-rata Akhir</th>
              <th style="width: 12%;">Predikat</th>
            </tr>
          </thead>
          <tbody>
            ${
              staffScoreSummaries.length === 0
                ? `<tr><td colspan="8" style="text-align: center; color: #94a3b8; padding: 14px;">Belum ada data penilaian kordinator pada rentang periode & filter ini. (Tips: Gunakan mode Mingguan, Bulanan, atau Semua Waktu untuk rekap evaluasi hari Sabtu)</td></tr>`
                : staffScoreSummaries
                    .map((st, idx) => {
                      const kAvg = st.kordScores.length > 0 ? st.kordScores.reduce((a, b) => a + b, 0) / st.kordScores.length : null;
                      const kuAvg = st.kuScores.length > 0 ? st.kuScores.reduce((a, b) => a + b, 0) / st.kuScores.length : null;
                      const fAvg = st.finalScores.length > 0 ? st.finalScores.reduce((a, b) => a + b, 0) / st.finalScores.length : 0;
                      const pred = getPredikatInfo(fAvg);
                      return `
                <tr>
                  <td style="text-align: center; font-weight: 700;">${idx + 1}</td>
                  <td>
                    <div style="font-weight: 800; color: #0f172a;">${escapeHtml(st.userName)}</div>
                    ${st.latestNotes ? `<div style="font-size: 8px; color: #64748b; font-style: italic; margin-top: 2px;">"${escapeHtml(st.latestNotes)}"</div>` : ''}
                  </td>
                  <td>
                    <span class="badge ${st.division === 'PLH' ? 'badge-internal' : 'badge-completed'}" style="font-size: 7.5px;">${escapeHtml(st.division)}</span>
                    <div style="font-size: 8.5px; font-weight: 700; color: #334155; margin-top: 2px;">${escapeHtml(st.unit)}</div>
                  </td>
                  <td style="text-align: center; font-weight: 700;">${st.evalCount}x</td>
                  <td style="text-align: center; font-weight: 800; color: #1d4ed8;">${kAvg !== null ? kAvg.toFixed(2) : '—'}</td>
                  <td style="text-align: center; font-weight: 800; color: #4338ca;">${kuAvg !== null ? kuAvg.toFixed(2) : '—'}</td>
                  <td style="text-align: center; font-weight: 900; font-size: 11px; color: #047857;">${fAvg.toFixed(2)}</td>
                  <td><span class="badge ${pred.badge}" style="font-size: 7.5px;">${pred.label}</span></td>
                </tr>
              `;
                    })
                    .join('') +
                  `
                <tr style="background-color: #f1f5f9; font-weight: 800;">
                  <td colspan="3" style="text-align: right; text-transform: uppercase; font-size: 9.5px;">RATA-RATA KESELURUHAN TIM:</td>
                  <td style="text-align: center;">${filteredScores.length}x</td>
                  <td style="text-align: center; color: #1d4ed8;">${avgTeamKord !== null ? avgTeamKord.toFixed(2) : '—'}</td>
                  <td style="text-align: center; color: #4338ca;">${avgTeamKu !== null ? avgTeamKu.toFixed(2) : '—'}</td>
                  <td style="text-align: center; color: #047857; font-size: 11px;">${avgTeamFinal !== null ? avgTeamFinal.toFixed(2) : '—'}</td>
                  <td>${overallPred ? `<span class="badge ${overallPred.badge}" style="font-size: 7.5px;">${overallPred.label}</span>` : '-'}</td>
                </tr>
              `
            }
          </tbody>
        </table>

        ${
          filteredScores.length > 0
            ? `
          <div style="font-size: 9.5px; font-weight: 800; color: #334155; margin: 10px 0 4px 0;">
            2. Riwayat Detail Input Penilaian Mingguan (${filteredScores.length} Data)
          </div>
          <table>
            <thead>
              <tr>
                <th style="width: 4%;">No</th>
                <th style="width: 17%;">Tanggal / Pekan Evaluasi</th>
                <th style="width: 19%;">Petugas & Unit</th>
                <th style="width: 15%;">Nilai Kordinator</th>
                <th style="width: 15%;">Nilai Kepala Unit</th>
                <th style="width: 10%; text-align: center;">Akumulasi</th>
                <th style="width: 20%;">Catatan / Arahan</th>
              </tr>
            </thead>
            <tbody>
              ${filteredScores
                .map((ws, idx) => {
                  const rawDate = normalizeDateString(ws.saturdayDate) || normalizeDateString(ws.timestamp);
                  const dateDisplay = rawDate ? formatJakartaDisplayDate(rawDate) : ws.dateRange || ws.saturdayDate || '-';
                  const kVal =
                    typeof ws.kordinatorScore === 'number'
                      ? ws.kordinatorScore
                      : ws.evaluatorRole !== 'kepala_unit'
                      ? ws.score
                      : undefined;
                  const kuVal = ws.kepalaUnitScore;
                  const finVal = ws.accumulatedScore ?? ws.score;
                  return `
                  <tr>
                    <td style="text-align: center; font-weight: 700;">${idx + 1}</td>
                    <td>
                      <div style="font-weight: 700; color: #0f172a; font-size: 9px;">${escapeHtml(dateDisplay)}</div>
                      ${ws.dateRange ? `<div style="font-size: 7.5px; color: #64748b;">${escapeHtml(ws.dateRange)}</div>` : ''}
                    </td>
                    <td>
                      <div style="font-weight: 800; color: #0f172a;">${escapeHtml(ws.userName)}</div>
                      <div style="font-size: 8px; color: #64748b;">${escapeHtml(ws.division || 'OB')} • ${escapeHtml(ws.unit)}</div>
                    </td>
                    <td>
                      ${kVal !== undefined ? `<strong style="color: #1d4ed8;">${kVal.toFixed(2)}</strong><div style="font-size: 7.5px; color: #64748b;">${escapeHtml(ws.kordinatorName || 'Kordinator')}</div>` : '<span style="color: #94a3b8;">—</span>'}
                    </td>
                    <td>
                      ${kuVal !== undefined ? `<strong style="color: #4338ca;">${kuVal.toFixed(2)}</strong><div style="font-size: 7.5px; color: #64748b;">${escapeHtml(ws.kepalaUnitName || 'Kepala Unit')}</div>` : '<span style="color: #94a3b8;">—</span>'}
                    </td>
                    <td style="text-align: center; font-weight: 900; color: #047857;">${typeof finVal === 'number' ? finVal.toFixed(2) : '-'}</td>
                    <td style="font-size: 8.5px; color: #334155; font-style: italic;">${escapeHtml(ws.kordinatorNotes || ws.kepalaUnitNotes || ws.notes || '-')}</td>
                  </tr>
                `;
                })
                .join('')}
            </tbody>
          </table>
        `
            : ''
        }
      </div>
    `);
  }

  // SECTION: Rincian Kriteria SOP (15 Standar Kebersihan OB & 4 Kriteria PLH)
  if (sectionSet.has('sop_kriteria')) {
    const secCode = nextSectionLetter();
    const obScores = filteredScores.filter((w) => (w.division || 'OB') === 'OB' && w.evaluationType !== 'PLH_4');
    const plhScores = filteredScores.filter((w) => w.division === 'PLH' || w.evaluationType === 'PLH_4');

    let criteriaHtml = '';

    if (division !== 'PLH' && (obScores.length > 0 || division === 'OB')) {
      criteriaHtml += `
        <div style="font-size: 9.5px; font-weight: 800; color: #0f172a; margin: 4px 0;">
          15 Kriteria Standar Kebersihan Divisi OB (${obScores.length} Evaluasi)
        </div>
        <table>
          <thead>
            <tr>
              <th style="width: 5%;">No</th>
              <th style="width: 45%;">Kriteria / Kategori Kebersihan OB</th>
              <th style="width: 17%; text-align: center;">Rata-rata Kordinator</th>
              <th style="width: 17%; text-align: center;">Rata-rata Gabungan</th>
              <th style="width: 16%;">Status Standar</th>
            </tr>
          </thead>
          <tbody>
            ${EVALUATION_CATEGORIES.map((cat, idx) => {
              const kordCatVals = obScores
                .map((w) => w.kordinatorCategoryScores?.[cat] ?? (w.evaluatorRole !== 'kepala_unit' ? w.categoryScores?.[cat] : undefined))
                .filter((v): v is number => typeof v === 'number' && !isNaN(v));
              const allCatVals = obScores
                .map((w) => w.categoryScores?.[cat])
                .filter((v): v is number => typeof v === 'number' && !isNaN(v));
              const avgK = kordCatVals.length > 0 ? kordCatVals.reduce((a, b) => a + b, 0) / kordCatVals.length : null;
              const avgAll = allCatVals.length > 0 ? allCatVals.reduce((a, b) => a + b, 0) / allCatVals.length : null;
              const pred = avgAll !== null ? getPredikatInfo(avgAll) : null;
              return `
                <tr>
                  <td style="text-align: center; font-weight: 700;">${idx + 1}</td>
                  <td style="font-weight: 700; color: #0f172a;">${escapeHtml(cat)}</td>
                  <td style="text-align: center; font-weight: 800; color: #1d4ed8;">${avgK !== null ? avgK.toFixed(2) : '—'}</td>
                  <td style="text-align: center; font-weight: 800; color: #047857;">${avgAll !== null ? avgAll.toFixed(2) : '—'}</td>
                  <td>${pred ? `<span class="badge ${pred.badge}" style="font-size: 7.5px;">${pred.label}</span>` : '<span style="color: #94a3b8;">Belum dinilai</span>'}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      `;
    }

    if (division !== 'OB' && (plhScores.length > 0 || division === 'PLH')) {
      criteriaHtml += `
        <div style="font-size: 9.5px; font-weight: 800; color: #065f46; margin: 8px 0 4px 0;">
          4 Kriteria Evaluasi Kordinator Divisi PLH (${plhScores.length} Evaluasi)
        </div>
        <table>
          <thead>
            <tr>
              <th style="width: 6%;">No</th>
              <th style="width: 52%;">Kriteria Kinerja Lapangan PLH</th>
              <th style="width: 22%; text-align: center;">Rata-rata Nilai Kordinator</th>
              <th style="width: 20%;">Status Standar</th>
            </tr>
          </thead>
          <tbody>
            ${PLH_EVALUATION_CATEGORIES.map((cat, idx) => {
              const vals = plhScores
                .map((w) => w.categoryScores?.[cat] ?? w.kordinatorCategoryScores?.[cat])
                .filter((v): v is number => typeof v === 'number' && !isNaN(v));
              const avg = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
              const pred = avg !== null ? getPredikatInfo(avg) : null;
              return `
                <tr>
                  <td style="text-align: center; font-weight: 700;">${idx + 1}</td>
                  <td style="font-weight: 700; color: #0f172a;">${escapeHtml(cat)}</td>
                  <td style="text-align: center; font-weight: 800; color: #047857;">${avg !== null ? avg.toFixed(2) : '—'}</td>
                  <td>${pred ? `<span class="badge ${pred.badge}" style="font-size: 7.5px;">${pred.label}</span>` : '<span style="color: #94a3b8;">Belum dinilai</span>'}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      `;
    }

    if (!criteriaHtml) {
      criteriaHtml = `<div style="padding: 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; color: #64748b; text-align: center;">Belum ada rincian evaluasi kategori pada periode & filter ini.</div>`;
    }

    partsHtml.push(`
      <div style="margin-top: 16px;">
        <h4 style="font-size: 11px; font-weight: 800; color: #0f172a; margin: 0 0 8px 0; text-transform: uppercase; border-left: 4px solid #6366f1; padding-left: 8px;">
          ${secCode}. RATA-RATA NILAI PER KATEGORI SOP & KRITERIA PENILAIAN
        </h4>
        ${criteriaHtml}
      </div>
    `);
  }

  // SECTION: Work Order Tugas
  if (sectionSet.has('work_order')) {
    const secCode = nextSectionLetter();
    partsHtml.push(`
      <div style="margin-top: 16px;">
        <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px;">
          <h4 style="font-size: 11px; font-weight: 800; color: #0f172a; margin: 0; text-transform: uppercase; border-left: 4px solid #059669; padding-left: 8px;">
            ${secCode}. RINCIAN REALISASI WORK ORDER TUGAS (${woData.displayedItems.length} ITEM)
          </h4>
          <span style="font-size: 9px; font-weight: 700; color: #047857;">
            Realisasi: ${woData.percentDone}% (${woData.finishedTasks}/${woData.totalAssigned}) • Foto Drive: ${woData.withPhotos}
          </span>
        </div>
        ${renderWorkOrderTableHtml(woData.displayedItems)}
      </div>
    `);
  }

  // SECTION: Job Bareng & Tugas Insidental
  if (sectionSet.has('job_bareng')) {
    const secCode = nextSectionLetter();
    partsHtml.push(`
      <div style="margin-top: 16px;">
        <h4 style="font-size: 11px; font-weight: 800; color: #0f172a; margin: 0 0 8px 0; text-transform: uppercase; border-left: 4px solid #d97706; padding-left: 8px;">
          ${secCode}. REKAP JOB BARENG & TUGAS INSIDENTAL (${filteredJobBareng.length} KEGIATAN)
        </h4>
        <table>
          <thead>
            <tr>
              <th style="width: 4%;">No</th>
              <th style="width: 12%;">Tanggal</th>
              <th style="width: 26%;">Judul & Uraian Kegiatan</th>
              <th style="width: 13%;">Jenis & Divisi</th>
              <th style="width: 14%;">Unit / Area Target</th>
              <th style="width: 11%;">Status</th>
              <th style="width: 20%;">Partisipasi & Petugas Selesai</th>
            </tr>
          </thead>
          <tbody>
            ${
              filteredJobBareng.length === 0
                ? `<tr><td colspan="7" style="text-align: center; color: #94a3b8; padding: 15px;">Tidak ada data Job Bareng / Tugas Insidental pada periode & filter ini.</td></tr>`
                : filteredJobBareng
                    .map((jb, idx) => {
                      const joinedNames = jb.participantNames || [];
                      const doneNames = jb.completedUserNames || [];
                      return `
                <tr>
                  <td style="text-align: center; font-weight: 700; vertical-align: top;">${idx + 1}</td>
                  <td style="vertical-align: top;">
                    <div style="font-weight: 700; color: #0f172a; font-size: 9px;">${formatJakartaDisplayDate(normalizeDateString(jb.date) || jb.date)}</div>
                    ${jb.timeTarget ? `<div style="font-size: 8px; color: #64748b;">${escapeHtml(jb.timeTarget)}</div>` : ''}
                  </td>
                  <td style="vertical-align: top;">
                    <div style="font-weight: 800; color: #0f172a;">${escapeHtml(jb.title)}</div>
                    ${jb.description ? `<div style="font-size: 8px; color: #475569; margin-top: 2px;">${escapeHtml(jb.description)}</div>` : ''}
                  </td>
                  <td style="vertical-align: top;">
                    <span class="badge ${jb.taskType === 'insidental' ? 'badge-urgent' : 'badge-vendor'}" style="font-size: 7.5px;">
                      ${jb.taskType === 'insidental' ? 'Insidental' : 'Job Bareng'}
                    </span>
                    <div style="font-size: 8px; font-weight: 700; color: #334155; margin-top: 2px;">Divisi: ${escapeHtml(jb.division || 'Semua')}</div>
                  </td>
                  <td style="vertical-align: top;">
                    <div style="font-weight: 700; color: #0f172a;">${escapeHtml(jb.targetUnit)}</div>
                    ${jb.targetArea ? `<div style="font-size: 8px; color: #047857;">${escapeHtml(jb.targetArea)}</div>` : ''}
                  </td>
                  <td style="vertical-align: top;">
                    <span class="badge ${jb.status === 'Selesai' ? 'badge-low' : jb.status === 'Aktif' ? 'badge-completed' : 'badge-urgent'}" style="font-size: 7.5px;">
                      ${escapeHtml(jb.status)}
                    </span>
                  </td>
                  <td style="vertical-align: top; font-size: 8px;">
                    <div><strong>Hadir:</strong> ${joinedNames.length} • <strong>Selesai:</strong> ${doneNames.length}</div>
                    ${
                      doneNames.length > 0
                        ? `<div style="color: #065f46; margin-top: 2px;">✓ ${escapeHtml(doneNames.join(', '))}</div>`
                        : joinedNames.length > 0
                        ? `<div style="color: #475569; margin-top: 2px;">Peserta: ${escapeHtml(joinedNames.join(', '))}</div>`
                        : jb.assignedUserNames && jb.assignedUserNames.length > 0
                        ? `<div style="color: #64748b; margin-top: 2px;">Ditugaskan: ${escapeHtml(jb.assignedUserNames.join(', '))}</div>`
                        : ''
                    }
                  </td>
                </tr>
              `;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>
    `);
  }

  // SECTION: Inspeksi Silang (Peer Inspection)
  if (sectionSet.has('inspeksi_silang')) {
    const secCode = nextSectionLetter();
    partsHtml.push(`
      <div style="margin-top: 16px;">
        <h4 style="font-size: 11px; font-weight: 800; color: #0f172a; margin: 0 0 8px 0; text-transform: uppercase; border-left: 4px solid #0284c7; padding-left: 8px;">
          ${secCode}. LAPORAN INSPEKSI SILANG / PEER INSPECTION (${filteredPeerInspections.length} DATA)
        </h4>
        <table>
          <thead>
            <tr>
              <th style="width: 4%;">No</th>
              <th style="width: 13%;">Tanggal</th>
              <th style="width: 18%;">Target Petugas & Unit</th>
              <th style="width: 16%;">Inspektor</th>
              <th style="width: 15%;">Area Diperiksa</th>
              <th style="width: 14%;">Status Temuan</th>
              <th style="width: 20%;">Checklist & Catatan</th>
            </tr>
          </thead>
          <tbody>
            ${
              filteredPeerInspections.length === 0
                ? `<tr><td colspan="7" style="text-align: center; color: #94a3b8; padding: 15px;">Tidak ada data inspeksi silang pada periode & filter ini.</td></tr>`
                : filteredPeerInspections
                    .map((pi, idx) => {
                      const passedCount = (pi.checklistItems || []).filter((c) => c.passed).length;
                      const totalChecklist = (pi.checklistItems || []).length;
                      const isTemuan = pi.status === 'Ada Temuan / Perlu Perbaikan';
                      return `
                <tr>
                  <td style="text-align: center; font-weight: 700; vertical-align: top;">${idx + 1}</td>
                  <td style="vertical-align: top; font-weight: 700; font-size: 9px;">${formatJakartaDisplayDate(normalizeDateString(pi.date || pi.timestamp) || pi.date)}</td>
                  <td style="vertical-align: top;">
                    <div style="font-weight: 800; color: #0f172a;">${escapeHtml(pi.targetUserName)}</div>
                    <div style="font-size: 8px; color: #64748b;">${escapeHtml(pi.division || 'OB')} • ${escapeHtml(pi.targetUnit)}</div>
                  </td>
                  <td style="vertical-align: top;">
                    <div style="font-weight: 700; color: #334155;">${escapeHtml(pi.inspectorName)}</div>
                    <div style="font-size: 8px; color: #64748b;">Unit ${escapeHtml(pi.inspectorUnit)}</div>
                  </td>
                  <td style="vertical-align: top; font-weight: 600;">${escapeHtml(pi.area)}</td>
                  <td style="vertical-align: top;">
                    <span class="badge ${isTemuan ? 'badge-urgent' : 'badge-low'}" style="font-size: 7.5px;">
                      ${escapeHtml(pi.status || 'Sesuai Standar')}
                    </span>
                  </td>
                  <td style="vertical-align: top; font-size: 8.5px;">
                    ${totalChecklist > 0 ? `<div style="font-weight: 700; color: #0f172a;">Checklist: ${passedCount}/${totalChecklist} Lolos</div>` : ''}
                    ${pi.notes ? `<div style="color: #475569; font-style: italic; margin-top: 2px;">"${escapeHtml(pi.notes)}"</div>` : ''}
                    ${pi.photoUrl ? `<a href="${getGoogleDriveViewLink(pi.photoUrl)}" target="_blank" style="font-size: 7.5px; color: #0284c7; text-decoration: underline; font-weight: 700;">🔗 Foto Temuan</a>` : ''}
                  </td>
                </tr>
              `;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>
    `);
  }

  // SECTION: Rekap Dinas Luar
  if (sectionSet.has('dinas_luar')) {
    const secCode = nextSectionLetter();
    partsHtml.push(`
      <div style="margin-top: 16px;">
        <h4 style="font-size: 11px; font-weight: 800; color: #0f172a; margin: 0 0 8px 0; text-transform: uppercase; border-left: 4px solid #0ea5e9; padding-left: 8px;">
          ${secCode}. REKAPITULASI PENGAJUAN DINAS LUAR (${filteredDinas.length} PENGAJUAN)
        </h4>
        <table>
          <thead>
            <tr>
              <th style="width: 4%;">No</th>
              <th style="width: 13%;">Tanggal</th>
              <th style="width: 20%;">Nama Petugas & Unit</th>
              <th style="width: 18%;">Tujuan Dinas</th>
              <th style="width: 25%;">Alasan / Keperluan</th>
              <th style="width: 10%;">Status</th>
              <th style="width: 10%;">Diproses Oleh</th>
            </tr>
          </thead>
          <tbody>
            ${
              filteredDinas.length === 0
                ? `<tr><td colspan="7" style="text-align: center; color: #94a3b8; padding: 15px;">Tidak ada pengajuan dinas luar pada periode & filter ini.</td></tr>`
                : filteredDinas
                    .map(
                      (dr, idx) => `
                <tr>
                  <td style="text-align: center; font-weight: 700;">${idx + 1}</td>
                  <td style="font-weight: 700; font-size: 9px;">${formatJakartaDisplayDate(normalizeDateString(dr.date) || dr.date)}</td>
                  <td>
                    <div style="font-weight: 800; color: #0f172a;">${escapeHtml(dr.userName)}</div>
                    <div style="font-size: 8px; color: #64748b;">${escapeHtml(dr.division || 'OB')} • ${escapeHtml(dr.unit)}</div>
                  </td>
                  <td style="font-weight: 700; color: #0f172a;">${escapeHtml(dr.destination)}</td>
                  <td style="font-size: 8.5px; color: #334155;">${escapeHtml(dr.reason)}</td>
                  <td>
                    <span class="badge ${dr.status === 'Disetujui' ? 'badge-low' : dr.status === 'Pending' ? 'badge-medium' : 'badge-urgent'}" style="font-size: 7.5px;">
                      ${escapeHtml(dr.status)}
                    </span>
                  </td>
                  <td style="font-size: 8px; color: #475569;">${escapeHtml(dr.approvedByName || '-')}</td>
                </tr>
              `
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    `);
  }

  // SECTION: Monitoring Pohon PLH
  if (sectionSet.has('pohon_plh')) {
    const secCode = nextSectionLetter();
    partsHtml.push(`
      <div style="margin-top: 16px;">
        <h4 style="font-size: 11px; font-weight: 800; color: #0f172a; margin: 0 0 8px 0; text-transform: uppercase; border-left: 4px solid #15803d; padding-left: 8px;">
          ${secCode}. RINGKASAN MONITORING & WORK ORDER POHON PLH (${filteredTrees.length} POHON)
        </h4>
        <table>
          <thead>
            <tr>
              <th style="width: 4%;">No</th>
              <th style="width: 24%;">Nama Pohon & Area</th>
              <th style="width: 14%;">Kondisi Terkini</th>
              <th style="width: 18%;">Tindakan & Pelaksana</th>
              <th style="width: 18%;">Pengecekan Terakhir</th>
              <th style="width: 22%;">Status Tahapan Periode</th>
            </tr>
          </thead>
          <tbody>
            ${
              filteredTrees.length === 0
                ? `<tr><td colspan="6" style="text-align: center; color: #94a3b8; padding: 15px;">Tidak ada data monitoring pohon PLH sesuai filter.</td></tr>`
                : filteredTrees
                    .map((ord, idx) => {
                      const stages = getTreePeriodicStatusStages(ord, ord.inspectionHistory || []);
                      return `
                <tr>
                  <td style="text-align: center; font-weight: 700; vertical-align: top;">${idx + 1}</td>
                  <td style="vertical-align: top;">
                    <div style="font-weight: 800; color: #0f172a;">${escapeHtml(ord.treeName)}</div>
                    <div style="font-size: 8px; color: #047857; font-weight: 700;">${escapeHtml(ord.area)}</div>
                  </td>
                  <td style="vertical-align: top; font-weight: 700; color: ${ord.condition === 'Normal / Sehat' ? '#047857' : '#b45309'};">
                    ${escapeHtml(ord.condition)}
                  </td>
                  <td style="vertical-align: top; font-size: 8.5px;">
                    <div style="font-weight: 700;">${escapeHtml(ord.treatmentNeeded)}</div>
                    <span class="badge ${ord.handlerType === 'Vendor Luar' ? 'badge-vendor' : 'badge-internal'}" style="font-size: 7.5px; margin-top: 2px;">${escapeHtml(isTreeUnderTreatment(ord) ? getTreeHandlingStatusLabel(ord) : ord.handlerType)}</span>
                  </td>
                  <td style="vertical-align: top; font-size: 8.5px;">
                    <div><strong>Tgl:</strong> ${ord.lastCheckedDate ? formatJakartaDisplayDate(ord.lastCheckedDate) : '-'}</div>
                    <div><strong>Oleh:</strong> ${escapeHtml(sanitizePlhStaffName(ord.lastCheckedByName || ord.assignedStaffName, ord.area) || '-')}</div>
                  </td>
                  <td style="vertical-align: top;">
                    <div style="display: flex; flex-direction: column; gap: 3px;">
                      ${stages
                        .map(
                          (st) => `
                        <div style="background: ${st.badgeBg}; border: 1px solid ${st.badgeBorder}; border-radius: 4px; padding: 2px 4px;">
                          <div style="font-size: 7.5px; font-weight: 800; color: ${st.badgeText};">${st.badgeLabel}</div>
                          <div style="font-size: 6.5px; color: #475569;">${st.periodLabel}${st.dateText ? ` • ${st.dateText}` : ''}</div>
                        </div>
                      `
                        )
                        .join('')}
                    </div>
                  </td>
                </tr>
              `;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>
    `);
  }

  // SECTION: Input Pekerjaan Tambahan PLH (Muncul jika dicentang ATAU otomatis saat cetak Work Order / Job Bareng PLH jika ada datanya)
  const shouldIncludePlhAdhocSection =
    division !== 'OB' &&
    (sectionSet.has('pekerjaan_tambahan_plh') ||
      ((sectionSet.has('work_order') || sectionSet.has('job_bareng') || sectionSet.has('ringkasan_kpi')) &&
        plhAdhocData.totalCount > 0));

  if (shouldIncludePlhAdhocSection) {
    const secCode = nextSectionLetter();
    partsHtml.push(renderPlhAdhocSectionHtml(plhAdhocData, woData.periodText, `${secCode}.`));
  }

  return `
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8">
      <title>${escapeHtml(docHeading)} - ${division === 'OB' ? 'OB & OG' : division}</title>
      ${getPrintStyles()}
    </head>
    <body>
      ${getLazuardiLetterhead(divisionText, docHeading, docNumber)}

      <!-- Meta Summary Box -->
      <div class="meta-box">
        <div class="meta-grid">
          <div class="meta-item">
            <span class="meta-label">Divisi Sasaran:</span>
            <span class="meta-value" style="color: #047857; font-size: 11px; font-weight: 800;">${divisionText}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Periode Laporan:</span>
            <span class="meta-value" style="color: #0284c7; font-weight: 700;">${escapeHtml(woData.periodText)}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Unit / Area Terpilih:</span>
            <span class="meta-value">${escapeHtml(unitFilter || 'Semua Unit / Area')}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Petugas Terpilih:</span>
            <span class="meta-value" style="color: #047857;">${escapeHtml(selectedStaffSummary)}</span>
          </div>
          <div class="meta-item" style="grid-column: span 2;">
            <span class="meta-label">Konten Laporan Dipilih:</span>
            <span class="meta-value" style="font-size: 9.5px; color: #1e293b;">
              ${sections.map((s) => sectionLabelsMap[s] || s).join(' • ')}
            </span>
          </div>
        </div>
      </div>

      ${partsHtml.join('\n')}

      <!-- Tanda Tangan Resmi Yayasan Lazuardi FM -->
      <div class="signature-grid" style="grid-template-columns: repeat(3, 1fr); margin-top: 32px; page-break-inside: avoid;">
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">DICETAK OLEH ADMIN / UNIT</div>
          <div class="signature-box">
            <strong>${escapeHtml(options.generatedByName || 'Admin Facility Management')}</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Tanggal: ${formatJakartaDisplayDate(getJakartaDateString())}</span>
          </div>
        </div>
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">
            ${division === 'PLH' ? 'KORDINATOR DIVISI PLH' : division === 'OB' ? 'KORDINATOR DIVISI OB & OG' : 'KORDINATOR LAPANGAN FM'}
          </div>
          <div class="signature-box">
            <strong>${division === 'PLH' ? 'Rahmat Hidayat' : division === 'OB' ? 'Lili Ariyanto' : 'Lili Ariyanto / Rahmat Hidayat'}</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Kordinator Lapangan FM</span>
          </div>
        </div>
        <div>
          <div style="font-size: 9px; color: #64748b; font-weight: 700;">KEPALA BAGIAN FM</div>
          <div class="signature-box">
            <strong>Alpian</strong><br/>
            <span style="font-size: 8.5px; color: #64748b;">Kepala Bagian Facility Management</span>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;
};

/**
 * Trigger window printing atau fallback download printable HTML
 * Menunggu seluruh aset gambar (termasuk foto Google Drive) selesai dimuat agar tidak blank/rusak
 */
export const printHtmlAsPdf = (htmlContent: string, title: string) => {
  const printWindow = window.open('', '_blank', 'width=950,height=850');
  if (printWindow) {
    printWindow.document.open();
    printWindow.document.write(htmlContent);
    printWindow.document.close();
    printWindow.focus();

    const triggerPrint = () => {
      setTimeout(() => {
        try {
          printWindow.focus();
          printWindow.print();
        } catch (e) {
          console.warn('Print trigger error:', e);
        }
      }, 500);
    };

    const imgs = Array.from(printWindow.document.images || []);
    if (imgs.length === 0) {
      triggerPrint();
    } else {
      let loadedCount = 0;
      let printTriggered = false;
      const onImageSettled = () => {
        loadedCount++;
        if (!printTriggered && loadedCount >= imgs.length) {
          printTriggered = true;
          triggerPrint();
        }
      };

      imgs.forEach((img) => {
        if (img.complete) {
          onImageSettled();
        } else {
          img.addEventListener('load', onImageSettled, { once: true });
          img.addEventListener('error', onImageSettled, { once: true });
        }
      });

      // Safety timeout: jika ada gambar yang lambat, cetak tetap terbuka maksimal 2.8s
      setTimeout(() => {
        if (!printTriggered) {
          printTriggered = true;
          triggerPrint();
        }
      }, 2800);
    }
  } else {
    // Fallback using hidden iframe
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(htmlContent);
      doc.close();

      const triggerIframePrint = () => {
        setTimeout(() => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } catch (e) {
            console.warn('Iframe print error:', e);
          }
          setTimeout(() => {
            if (document.body.contains(iframe)) {
              document.body.removeChild(iframe);
            }
          }, 3000);
        }, 500);
      };

      const imgs = Array.from(doc.images || []);
      if (imgs.length === 0) {
        triggerIframePrint();
      } else {
        let loaded = 0;
        let triggered = false;
        const onSettled = () => {
          loaded++;
          if (!triggered && loaded >= imgs.length) {
            triggered = true;
            triggerIframePrint();
          }
        };
        imgs.forEach((img) => {
          if (img.complete) {
            onSettled();
          } else {
            img.addEventListener('load', onSettled, { once: true });
            img.addEventListener('error', onSettled, { once: true });
          }
        });
        setTimeout(() => {
          if (!triggered) {
            triggered = true;
            triggerIframePrint();
          }
        }, 2800);
      }
    }
  }
};
