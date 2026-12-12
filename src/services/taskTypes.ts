/**
 * Types partagés pour les listes de tâches et tâches CalDAV
 */

export interface TaskList {
  id: string;
  url: string;
  displayName: string;
  color?: string;
  description?: string;
  taskCount?: number;
}

export interface Task {
  id: string;
  url: string;
  uid: string;
  summary: string;
  description?: string;
  status: 'NEEDS-ACTION' | 'IN-PROCESS' | 'COMPLETED' | 'CANCELLED';
  priority?: number; // 1-9, 1=highest
  percentComplete?: number;
  due?: string;
  created?: string;
  lastModified?: string;
  categories?: string[];
  calendarUrl: string;
}
