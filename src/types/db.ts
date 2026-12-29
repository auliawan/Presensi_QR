export type WorkspaceRole = 'owner' | 'admin';
export type AttendanceStatus = 'hadir' | 'izin' | 'sakit' | 'alpa';
export type AttendanceMethod = 'qr' | 'manual';

export interface Workspace {
  id: string;
  owner_id: string;
  name: string;
  code: string;
  created_at: string;
}

export interface WorkspaceMembership {
  role: WorkspaceRole;
  workspace: Workspace;
}

export interface WorkspaceMemberInfo {
  user_id: string;
  email: string;
  role: WorkspaceRole;
}

export interface WorkspaceInvite {
  workspace_id: string;
  email: string;
  role: WorkspaceRole;
  created_at: string;
}

export type WorkspaceRequestStatus = 'pending' | 'approved' | 'rejected';

export interface WorkspaceRequest {
  id: string;
  user_id: string;
  workspace_name: string;
  status: WorkspaceRequestStatus;
  created_at: string;
}

export interface SuperadminWorkspaceRequest extends WorkspaceRequest {
  email: string;
}

export interface AdminUserSummary {
  user_id: string;
  email: string;
  created_at: string;
  owned_workspaces_count: number;
  admin_workspaces_count: number;
}

export interface AdminWorkspaceSummary {
  workspace_id: string;
  name: string;
  owner_email: string;
  member_count: number;
  participant_count: number;
  created_at: string;
}

export interface Participant {
  id: string;
  workspace_id: string;
  external_id: string;
  name: string;
  group_name: string | null;
  qr_token: string;
  created_at: string;
}

export interface Category {
  id: string;
  workspace_id: string;
  name: string;
  created_at: string;
}

export interface ParticipantCategory {
  participant_id: string;
  category_id: string;
}

export interface Attendance {
  id: string;
  workspace_id: string;
  participant_id: string;
  date: string;
  checked_in_at: string;
  status: AttendanceStatus;
  method: AttendanceMethod;
}

export interface Announcement {
  id: string;
  workspace_id: string;
  title: string;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface ParticipantPortalData {
  workspace_name: string;
  participant_name: string;
  external_id: string;
  group_name: string | null;
  qr_token: string;
  stats: {
    hadir: number;
    izin: number;
    sakit: number;
    alpa: number;
    total_records: number;
    percentage: number;
  };
  recent_attendance: {
    date: string;
    time: string;
    status: AttendanceStatus;
    method: AttendanceMethod;
  }[];
  announcements: {
    id: string;
    title: string;
    body: string;
    created_at: string;
    updated_at: string;
  }[];
}
