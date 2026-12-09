import {
  Check,
  CloudUpload,
  Copy,
  Eye,
  KeyRound,
  Link2,
  Mail,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';
import { DEFAULT_WORKSPACE_ID } from '../firebase';
import {
  InviteRole,
  WorkspaceAllowedEmailInfo,
  WorkspaceInfo,
  WorkspaceInviteInfo,
  WorkspaceMemberInfo,
} from '../services/workspaceService';
import { WorkspaceRole } from '../types/fleet';

function formatRoleLabel(role: WorkspaceRole): string {
  if (role === 'admin') return 'Admin';
  if (role === 'scm') return 'SCM (Tracking Part)';
  if (role === 'viewer') return 'Pengunjung (Hanya Lihat)';
  return 'Operator';
}

interface TeamManagementModalProps {
  isOpen: boolean;
  workspace: WorkspaceInfo | null;
  membership: WorkspaceMemberInfo | null;
  isOwnerOrAdmin: boolean;
  currentUserUid: string;
  ownerUid?: string;
  hasLocalMigrationData: boolean;
  localSummaryText: string;
  onClose: () => void;
  onLoadTeamDetails: () => Promise<{
    members: WorkspaceMemberInfo[];
    invites: WorkspaceInviteInfo[];
    allowedEmails: WorkspaceAllowedEmailInfo[];
  }>;
  onCreateInviteCode: (role: InviteRole) => Promise<WorkspaceInviteInfo | null>;
  onToggleInviteActive: (code: string, active: boolean) => Promise<void>;
  onAllowEmail: (email: string, role: WorkspaceRole) => Promise<WorkspaceAllowedEmailInfo>;
  onRemoveAllowedEmail: (emailHash: string) => Promise<void>;
  onUpdateMemberRole?: (memberUid: string, nextRole: WorkspaceRole) => Promise<void>;
  onRemoveMember: (memberUid: string) => Promise<void>;
  onMigrateLocalToCloud: () => Promise<void>;
}

export function TeamManagementModal({
  isOpen,
  workspace,
  membership,
  isOwnerOrAdmin,
  currentUserUid,
  ownerUid,
  hasLocalMigrationData,
  localSummaryText,
  onClose,
  onLoadTeamDetails,
  onCreateInviteCode,
  onToggleInviteActive,
  onAllowEmail,
  onRemoveAllowedEmail,
  onUpdateMemberRole,
  onRemoveMember,
  onMigrateLocalToCloud,
}: TeamManagementModalProps) {
  const [members, setMembers] = useState<WorkspaceMemberInfo[]>([]);
  const [invites, setInvites] = useState<WorkspaceInviteInfo[]>([]);
  const [allowedEmails, setAllowedEmails] = useState<WorkspaceAllowedEmailInfo[]>([]);
  const [emailInput, setEmailInput] = useState('');
  const [emailRole, setEmailRole] = useState<WorkspaceRole>('operator');
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const refreshDetails = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await onLoadTeamDetails();
      setMembers(res.members);
      setInvites(res.invites);
      setAllowedEmails(res.allowedEmails);
    } catch {
      setErrorMsg('Gagal memuat daftar anggota dan undangan.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && isOwnerOrAdmin) {
      void refreshDetails();
    }
  }, [isOpen, isOwnerOrAdmin]);

  if (!isOpen) return null;

  const activeOperatorInvite = invites.find((inv) => inv.active && inv.role === 'operator');
  const activeScmInvite = invites.find((inv) => inv.active && inv.role === 'scm');
  const activeViewerInvite = invites.find((inv) => inv.active && inv.role === 'viewer');
  const shareCode =
    activeOperatorInvite?.code ||
    (membership?.role !== 'scm' && membership?.role !== 'viewer' ? membership?.inviteCode : '') ||
    '';
  const scmShareCode = activeScmInvite?.code || '';
  const viewerShareCode = activeViewerInvite?.code || '';
  const originUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const isDevPreviewUrl = originUrl.includes('ais-dev-');
  const wsId = workspace?.id || DEFAULT_WORKSPACE_ID;
  const inviteLink = shareCode
    ? `${originUrl}/?ws=${encodeURIComponent(wsId)}&invite=${encodeURIComponent(shareCode)}`
    : originUrl;
  const scmInviteLink = scmShareCode
    ? `${originUrl}/?ws=${encodeURIComponent(wsId)}&invite=${encodeURIComponent(scmShareCode)}`
    : '';
  const viewerInviteLink = viewerShareCode
    ? `${originUrl}/?ws=${encodeURIComponent(wsId)}&invite=${encodeURIComponent(viewerShareCode)}`
    : '';
  const scmWhatsappText = scmShareCode
    ? [
        '*UNDANGAN KHUSUS TEAM SCM*',
        '*Monitoring Breakdown IP HAULING KARUNIA ARMADA INDONESIA*',
        '',
        'Silakan buka link di bawah dan login menggunakan akun Google pribadi Anda untuk mengakses tab *ROLE SCM* (Tracking Part Unit B1):',
        scmInviteLink,
        '',
        `Kode Undangan SCM: *${scmShareCode}*`,
      ].join('\n')
    : '';
  const viewerWhatsappText = viewerShareCode
    ? [
        '*UNDANGAN PENGUNJUNG (HANYA LIHAT / READ-ONLY)*',
        '*Monitoring Breakdown IP HAULING KARUNIA ARMADA INDONESIA*',
        '',
        'Silakan buka link di bawah dan login menggunakan akun Google pribadi Anda untuk memantau Board Operasi, PA Per Jam, Waiting Part, dan Riwayat RFU (akses hanya lihat & ekspor laporan, tanpa izin ubah data):',
        viewerInviteLink,
        '',
        `Kode Undangan Pengunjung: *${viewerShareCode}*`,
      ].join('\n')
    : '';

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      setErrorMsg('Gagal menyalin ke clipboard.');
    }
  };

  const handleGenerateInvite = async (role: InviteRole) => {
    setBusyAction(`create-invite-${role}`);
    setErrorMsg(null);
    try {
      const created = await onCreateInviteCode(role);
      if (created) {
        setInvites((prev) => [created, ...prev.filter((inv) => inv.code !== created.code)]);
      }
    } catch {
      setErrorMsg(
        role === 'scm'
          ? 'Gagal membuat kode undangan khusus Team SCM.'
          : role === 'viewer'
            ? 'Gagal membuat kode undangan khusus Pengunjung.'
            : 'Gagal membuat kode undangan baru.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleInvite = async (code: string, nextActive: boolean) => {
    setBusyAction(`toggle-${code}`);
    try {
      await onToggleInviteActive(code, nextActive);
      setInvites((prev) =>
        prev.map((inv) => (inv.code === code ? { ...inv, active: nextActive } : inv))
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteMember = async (memberUid: string) => {
    setBusyAction(`remove-${memberUid}`);
    setErrorMsg(null);
    try {
      await onRemoveMember(memberUid);
      setMembers((prev) => prev.filter((m) => m.uid !== memberUid));
    } catch {
      setErrorMsg('Gagal mencabut akses anggota tim.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleChangeRole = async (memberUid: string, nextRole: WorkspaceRole) => {
    if (!onUpdateMemberRole) return;
    setBusyAction(`role-${memberUid}`);
    setErrorMsg(null);
    try {
      await onUpdateMemberRole(memberUid, nextRole);
      setMembers((prev) =>
        prev.map((m) => (m.uid === memberUid ? { ...m, role: nextRole } : m))
      );
    } catch {
      setErrorMsg('Gagal mengubah peran anggota tim.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleMigrate = async () => {
    setBusyAction('migrate');
    try {
      await onMigrateLocalToCloud();
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddAllowedEmail = async (e: FormEvent) => {
    e.preventDefault();
    if (!emailInput.trim()) return;
    setBusyAction('add-email');
    setErrorMsg(null);
    try {
      const added = await onAllowEmail(emailInput, emailRole);
      setAllowedEmails((prev) => {
        const filtered = prev.filter((item) => item.emailHash !== added.emailHash);
        return [added, ...filtered];
      });
      setEmailInput('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mendaftarkan email rekan kerja.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteAllowedEmail = async (emailHash: string) => {
    setBusyAction(`del-email-${emailHash}`);
    setErrorMsg(null);
    try {
      await onRemoveAllowedEmail(emailHash);
      setAllowedEmails((prev) => prev.filter((item) => item.emailHash !== emailHash));
    } catch {
      setErrorMsg('Gagal menghapus email dari daftar akses langsung.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-slate-950/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="team-modal-title"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-lg shadow-xl overflow-hidden max-h-[92vh] sm:max-h-[90vh] flex flex-col">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <h2 id="team-modal-title" className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
              Tim Online &amp; Akses Rekan Kerja
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-5 overflow-y-auto ops-scroll">
          {/* Workspace & Current User Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-md text-xs">
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Workspace Aktif</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {workspace?.name || 'IP HAULING KARUNIA ARMADA INDONESIA'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Peran Anda</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {membership?.displayName || 'Anggota Tim'} ·{' '}
                {isOwnerOrAdmin ? 'Admin Tim' : formatRoleLabel(membership?.role ?? 'operator')}
              </span>
            </div>
          </div>

          {isDevPreviewUrl && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/80 rounded-md text-xs text-amber-950 dark:text-amber-200 leading-relaxed">
              Anda sedang membuka mode editor/preview pengembang (<span className="font-mono">ais-dev-</span>). Untuk dibagikan ke rekan/pengunjung, buka aplikasi lewat tombol <strong>Share App</strong> (<span className="font-mono">ais-pre-...</span>) lalu salin link dari sana, atau cukup kirimkan <strong>Kode Undangan</strong> (<span className="font-mono font-semibold">KAI-VIEWER</span> / <span className="font-mono font-semibold">KAI-SCM</span>) untuk dimasukkan setelah login.
            </div>
          )}

          {/* Share Link & Invite Code Section: Operator */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wide">
                    Undangan Tim Operasional (Operator)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Untuk mekanik / pengawas lapangan — akses seluruh tab monitoring operasional.
                  </p>
                </div>
              </div>
              {isOwnerOrAdmin && (
                <button
                  type="button"
                  disabled={busyAction === 'create-invite-operator'}
                  onClick={() => void handleGenerateInvite('operator')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded cursor-pointer whitespace-nowrap shrink-0"
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {busyAction === 'create-invite-operator' ? 'Membuat...' : 'Buat Kode Operator'}
                  </span>
                </button>
              )}
            </div>

            {shareCode ? (
              <div className="space-y-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Link Masuk Otomatis Operator (tinggal buka link &amp; login Google)
                  </label>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={inviteLink}
                      className="w-full sm:flex-1 min-w-0 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2.5 py-2 sm:py-1.5 text-slate-700 dark:text-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopy(inviteLink, 'link')}
                      className="w-full sm:w-auto min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copiedKey === 'link' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedKey === 'link' ? 'Tersalin' : 'Salin Link'}</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    Kode Operator Aktif:{' '}
                    <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{shareCode}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(shareCode, 'code')}
                    className="min-h-[36px] sm:min-h-0 inline-flex items-center gap-1 px-3 py-1.5 sm:py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {copiedKey === 'code' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedKey === 'code' ? 'Kode Tersalin' : 'Salin Kode'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Belum ada kode undangan Operator aktif. Admin dapat membuat kode baru di atas.
              </p>
            )}
          </div>

          {/* Dedicated Share Link & Invite Code Section: Team SCM */}
          {isOwnerOrAdmin && (
            <div className="border border-indigo-200 dark:border-indigo-900 bg-indigo-50/40 dark:bg-indigo-950/30 rounded-md p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-indigo-700 dark:text-indigo-400" aria-hidden="true" />
                  <div>
                    <h3 className="text-xs font-bold text-indigo-950 dark:text-indigo-200 uppercase tracking-wide">
                      Undangan Khusus Team SCM (Hanya Tab ROLE SCM)
                    </h3>
                    <p className="text-[11px] text-indigo-900/80 dark:text-indigo-300/90">
                      Anggota yang masuk lewat link/kode ini otomatis mendapat peran <strong>SCM</strong> dan terkunci hanya pada tab <strong>ROLE SCM</strong>.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyAction === 'create-invite-scm'}
                  onClick={() => void handleGenerateInvite('scm')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-indigo-800 dark:text-indigo-200 bg-white dark:bg-indigo-950/70 hover:bg-indigo-100 dark:hover:bg-indigo-900 border border-indigo-300 dark:border-indigo-800 rounded cursor-pointer whitespace-nowrap shrink-0"
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {busyAction === 'create-invite-scm'
                      ? 'Membuat...'
                      : scmShareCode
                        ? 'Buat Kode SCM Baru'
                        : 'Buat Undangan SCM'}
                  </span>
                </button>
              </div>

              {scmShareCode ? (
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-indigo-950 dark:text-indigo-200 mb-1">
                      Link Masuk Otomatis Team SCM
                    </label>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={scmInviteLink}
                        className="w-full sm:flex-1 min-w-0 text-xs font-mono bg-white dark:bg-slate-950 border border-indigo-200 dark:border-indigo-800 rounded px-2.5 py-2 sm:py-1.5 text-slate-800 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopy(scmInviteLink, 'scm-link')}
                        className="w-full sm:w-auto min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {copiedKey === 'scm-link' ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedKey === 'scm-link' ? 'Link SCM Tersalin' : 'Salin Link SCM'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="text-xs text-indigo-950 dark:text-indigo-200">
                      Kode Undangan SCM Aktif:{' '}
                      <span className="font-mono font-bold text-indigo-900 dark:text-indigo-100">{scmShareCode}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopy(scmShareCode, 'scm-code')}
                        className="min-h-[36px] sm:min-h-0 inline-flex items-center gap-1 px-3 py-1.5 sm:py-1 text-xs font-medium text-indigo-900 dark:text-indigo-200 bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-800 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {copiedKey === 'scm-code' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedKey === 'scm-code' ? 'Kode Tersalin' : 'Salin Kode SCM'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopy(scmWhatsappText, 'scm-wa')}
                        className="min-h-[36px] sm:min-h-0 inline-flex items-center gap-1 px-3 py-1.5 sm:py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-950 rounded cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {copiedKey === 'scm-wa' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedKey === 'scm-wa' ? 'Undangan WA Tersalin' : 'Salin Undangan WA'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                  <p className="text-xs text-indigo-900/80 dark:text-indigo-300">
                    Belum ada kode undangan khusus Team SCM yang aktif.
                  </p>
                  <button
                    type="button"
                    disabled={busyAction === 'create-invite-scm'}
                    onClick={() => void handleGenerateInvite('scm')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Buat Kode Undangan Team SCM</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Dedicated Share Link & Invite Code Section: Visitor (Pengunjung Read-Only) */}
          {isOwnerOrAdmin && (
            <div className="border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/30 rounded-md p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Eye className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                  <div>
                    <h3 className="text-xs font-bold text-emerald-950 dark:text-emerald-200 uppercase tracking-wide">
                      Undangan Khusus Pengunjung (Hanya Lihat / Read-Only)
                    </h3>
                    <p className="text-[11px] text-emerald-900/80 dark:text-emerald-300/90">
                      Cocok untuk manajemen, pengawas tamu, atau KTT — bisa memantau seluruh tab &amp; unduh laporan PDF/CSV/WA, namun tidak bisa mengubah data apa pun.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyAction === 'create-invite-viewer'}
                  onClick={() => void handleGenerateInvite('viewer')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-200 bg-white dark:bg-emerald-950/70 hover:bg-emerald-100 dark:hover:bg-emerald-900 border border-emerald-300 dark:border-emerald-800 rounded cursor-pointer whitespace-nowrap shrink-0"
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {busyAction === 'create-invite-viewer'
                      ? 'Membuat...'
                      : viewerShareCode
                        ? 'Buat Kode Pengunjung Baru'
                        : 'Buat Undangan Pengunjung'}
                  </span>
                </button>
              </div>

              {viewerShareCode ? (
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-emerald-950 dark:text-emerald-200 mb-1">
                      Link Masuk Otomatis Pengunjung (Hanya Lihat)
                    </label>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={viewerInviteLink}
                        className="w-full sm:flex-1 min-w-0 text-xs font-mono bg-white dark:bg-slate-950 border border-emerald-200 dark:border-emerald-800 rounded px-2.5 py-2 sm:py-1.5 text-slate-800 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopy(viewerInviteLink, 'viewer-link')}
                        className="w-full sm:w-auto min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {copiedKey === 'viewer-link' ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedKey === 'viewer-link' ? 'Link Pengunjung Tersalin' : 'Salin Link Pengunjung'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="text-xs text-emerald-950 dark:text-emerald-200">
                      Kode Undangan Pengunjung Aktif:{' '}
                      <span className="font-mono font-bold text-emerald-900 dark:text-emerald-100">{viewerShareCode}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopy(viewerShareCode, 'viewer-code')}
                        className="min-h-[36px] sm:min-h-0 inline-flex items-center gap-1 px-3 py-1.5 sm:py-1 text-xs font-medium text-emerald-900 dark:text-emerald-200 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950 rounded cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {copiedKey === 'viewer-code' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedKey === 'viewer-code' ? 'Kode Tersalin' : 'Salin Kode'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopy(viewerWhatsappText, 'viewer-wa')}
                        className="min-h-[36px] sm:min-h-0 inline-flex items-center gap-1 px-3 py-1.5 sm:py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-white dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-950 rounded cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {copiedKey === 'viewer-wa' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedKey === 'viewer-wa' ? 'Undangan WA Tersalin' : 'Salin Undangan WA'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                  <p className="text-xs text-emerald-900/80 dark:text-emerald-300">
                    Belum ada kode undangan khusus Pengunjung yang aktif.
                  </p>
                  <button
                    type="button"
                    disabled={busyAction === 'create-invite-viewer'}
                    onClick={() => void handleGenerateInvite('viewer')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Buat Kode Undangan Pengunjung</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Local Migration Utility */}
          {hasLocalMigrationData && (
            <div className="border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/40 rounded-md p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-amber-950 dark:text-amber-200">
                  Data Lokal Browser Terdeteksi
                </p>
                <p className="text-xs text-amber-800 dark:text-amber-300">{localSummaryText}</p>
              </div>
              <button
                type="button"
                disabled={busyAction === 'migrate'}
                onClick={() => void handleMigrate()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-60 rounded cursor-pointer whitespace-nowrap shrink-0"
              >
                <CloudUpload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {busyAction === 'migrate' ? 'Mengunggah...' : 'Unggah ke Cloud Tim'}
                </span>
              </button>
            </div>
          )}

          {/* Admin Section: Invites & Team Members */}
          {isOwnerOrAdmin && (
            <div className="space-y-4">
              {errorMsg && (
                <div className="p-2.5 rounded bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-300">
                  {errorMsg}
                </div>
              )}

              {/* Direct Personal Email Allowlist */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-3 bg-slate-50/40 dark:bg-slate-800/30">
                <div>
                  <div className="flex items-center gap-2">
                    <Mail className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                    <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wide">
                      Daftarkan Email Pribadi Rekan Kerja (Masuk Otomatis)
                    </h3>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    Rekan kerja yang email Google/Gmail pribadinya didaftarkan di sini bisa langsung masuk tanpa perlu mengetik kode undangan.
                  </p>
                </div>

                <form
                  onSubmit={(e) => void handleAddAllowedEmail(e)}
                  className="flex flex-col sm:flex-row gap-2"
                >
                  <input
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="contoh: temankerja@gmail.com"
                    required
                    maxLength={160}
                    className="w-full sm:flex-1 min-w-0 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2.5 py-2 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <select
                    aria-label="Peran default email"
                    value={emailRole}
                    onChange={(e) => setEmailRole(e.target.value as WorkspaceRole)}
                    className="px-2.5 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
                  >
                    <option value="operator" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Operator</option>
                    <option value="viewer" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Pengunjung (Hanya Lihat)</option>
                    <option value="scm" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">SCM (Khusus Tab ROLE SCM)</option>
                    <option value="admin" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Admin</option>
                  </select>
                  <button
                    type="submit"
                    disabled={busyAction === 'add-email' || !emailInput.trim()}
                    className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{busyAction === 'add-email' ? 'Menyimpan...' : 'Izinkan Email'}</span>
                  </button>
                </form>

                {allowedEmails.length > 0 && (
                  <div className="border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-md overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Email Terdaftar</th>
                          <th className="px-3 py-2 font-semibold">Peran</th>
                          <th className="px-3 py-2 font-semibold text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {allowedEmails.map((item) => (
                          <tr key={item.emailHash}>
                            <td className="px-3 py-2 font-mono text-slate-900 dark:text-slate-100 break-all">
                              {item.email}
                            </td>
                            <td className="px-3 py-2 text-slate-700 dark:text-slate-300">
                              {formatRoleLabel(item.role)}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                disabled={busyAction === `del-email-${item.emailHash}`}
                                onClick={() => void handleDeleteAllowedEmail(item.emailHash)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-red-700 dark:text-red-400 hover:underline cursor-pointer py-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Hapus</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Invite Codes Table */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wide">
                    Daftar Kode Undangan
                  </h3>
                  <button
                    type="button"
                    onClick={() => void refreshDetails()}
                    disabled={loading}
                    className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                    <span>Muat Ulang</span>
                  </button>
                </div>
                <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Kode</th>
                        <th className="px-3 py-2 font-semibold">Peran Undangan</th>
                        <th className="px-3 py-2 font-semibold">Status</th>
                        <th className="px-3 py-2 font-semibold text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {invites.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-3 py-3 text-slate-500 dark:text-slate-400 text-center">
                            Belum ada kode undangan.
                          </td>
                        </tr>
                      ) : (
                        invites.map((inv) => (
                          <tr key={inv.code}>
                            <td className="px-3 py-2.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {inv.code}
                            </td>
                            <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                              {inv.role === 'scm' ? (
                                <span className="font-semibold text-indigo-800 dark:text-indigo-300">
                                  SCM (Khusus ROLE SCM)
                                </span>
                              ) : inv.role === 'viewer' ? (
                                <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                                  Pengunjung (Hanya Lihat)
                                </span>
                              ) : (
                                <span>Operator</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                              {inv.active ? (
                                <span className="text-emerald-700 dark:text-emerald-400 font-medium">Aktif</span>
                              ) : (
                                <span className="text-slate-400 dark:text-slate-500">Nonaktif</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-3">
                              {inv.active && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopy(
                                      `${originUrl}/?ws=${encodeURIComponent(wsId)}&invite=${encodeURIComponent(inv.code)}`,
                                      `row-link-${inv.code}`
                                    )
                                  }
                                  className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:underline cursor-pointer py-1"
                                >
                                  {copiedKey === `row-link-${inv.code}` ? 'Link Tersalin' : 'Salin Link'}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busyAction === `toggle-${inv.code}`}
                                onClick={() => void handleToggleInvite(inv.code, !inv.active)}
                                className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer py-1"
                              >
                                {inv.active ? 'Nonaktifkan' : 'Aktifkan'}
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Members Table */}
              <div>
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wide mb-2">
                  Anggota Tim Terdaftar ({members.length})
                </h3>
                <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Nama Anggota</th>
                        <th className="px-3 py-2 font-semibold">Peran</th>
                        <th className="px-3 py-2 font-semibold text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {members.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="px-3 py-3 text-slate-500 dark:text-slate-400 text-center">
                            Memuat anggota...
                          </td>
                        </tr>
                      ) : (
                        members.map((m) => {
                          const effectiveOwner = ownerUid || workspace?.ownerUid;
                          const isTargetOwner = Boolean(effectiveOwner && m.uid === effectiveOwner);
                          const canManageTarget = m.uid !== currentUserUid && !isTargetOwner;
                          return (
                            <tr key={m.uid}>
                              <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                                {m.displayName}
                                {m.uid === currentUserUid && (
                                  <span className="ml-1.5 text-[11px] text-slate-500 dark:text-slate-400">(Anda)</span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                                {canManageTarget && onUpdateMemberRole ? (
                                  <select
                                    aria-label={`Peran ${m.displayName}`}
                                    value={m.role}
                                    disabled={busyAction === `role-${m.uid}`}
                                    onChange={(e) =>
                                      void handleChangeRole(
                                        m.uid,
                                        e.target.value as WorkspaceRole
                                      )
                                    }
                                    className="px-2 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
                                  >
                                    <option value="operator" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Operator</option>
                                    <option value="viewer" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Pengunjung (Hanya Lihat)</option>
                                    <option value="scm" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">SCM (Khusus Tab ROLE SCM)</option>
                                    <option value="admin" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Admin</option>
                                  </select>
                                ) : (
                                  <span>
                                    {formatRoleLabel(m.role)}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                {canManageTarget ? (
                                  <button
                                    type="button"
                                    disabled={busyAction === `remove-${m.uid}`}
                                    onClick={() => void handleDeleteMember(m.uid)}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-red-700 dark:text-red-400 hover:underline cursor-pointer py-1"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Keluarkan</span>
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                                    {isTargetOwner ? 'Owner' : 'Anda'}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-end pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-4 py-2 sm:py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
