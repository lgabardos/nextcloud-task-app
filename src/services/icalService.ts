/**
 * Logique iCalendar : parsing, construction et mise à jour de VTODO
 */

import { Task } from './taskTypes';

const TASK_STATUSES = ['NEEDS-ACTION', 'IN-PROCESS', 'COMPLETED', 'CANCELLED'] as const;

/**
 * Parse un composant iCalendar VTODO en objet Task
 */
export function parseVTodo(ical: string, url: string, calendarUrl: string): Task | null {
  // Extract VTODO block
  const todoMatch = ical.match(/BEGIN:VTODO([\s\S]*?)END:VTODO/i);
  if (!todoMatch) return null;
  const todo = todoMatch[1];

  const getField = (name: string): string | undefined => {
    // Handle folded lines (lines starting with space/tab are continuations)
    const unfolded = todo.replace(/\r?\n[ \t]/g, '');
    const regex = new RegExp(`^${name}(?:;[^:]*)?:(.*)$`, 'mi');
    const match = unfolded.match(regex);
    return match ? match[1].trim() : undefined;
  };

  const uid = getField('UID');
  const summary = getField('SUMMARY') || 'Sans titre';
  const statusRaw = getField('STATUS') || 'NEEDS-ACTION';
  const status = TASK_STATUSES.includes(statusRaw as Task['status'])
    ? (statusRaw as Task['status'])
    : 'NEEDS-ACTION';

  const priorityRaw = getField('PRIORITY');
  const priority = priorityRaw ? parseInt(priorityRaw, 10) : undefined;

  const percentRaw = getField('PERCENT-COMPLETE');
  const percentComplete = percentRaw ? parseInt(percentRaw, 10) : undefined;

  const description = getField('DESCRIPTION');
  const due = getField('DUE');
  const created = getField('CREATED');
  const lastModified = getField('LAST-MODIFIED');

  const categoriesRaw = getField('CATEGORIES');
  const categories = categoriesRaw ? categoriesRaw.split(',').map((c) => c.trim()) : undefined;

  return {
    id: url.split('/').pop() || url,
    url,
    uid: uid || url,
    summary,
    description,
    status,
    priority,
    percentComplete,
    due,
    created,
    lastModified,
    categories,
    calendarUrl,
  };
}

/**
 * Construit un VCALENDAR contenant un VTODO nouveau
 */
export function buildVTodo(task: {
  summary: string;
  description?: string;
  priority?: number;
  due?: string;
}): { ical: string; uid: string } {
  const uid = `${Date.now()}-${Math.random().toString(36).substring(2)}`;
  const now = iCalNow();

  const ical = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//NextcloudTasks//EN',
    'BEGIN:VTODO',
    `UID:${uid}`,
    `CREATED:${now}`,
    `LAST-MODIFIED:${now}`,
    `SUMMARY:${task.summary}`,
    task.description ? `DESCRIPTION:${task.description}` : null,
    task.priority ? `PRIORITY:${task.priority}` : null,
    task.due ? `DUE;VALUE=DATE:${task.due.replace(/-/g, '')}` : null,
    'STATUS:NEEDS-ACTION',
    'END:VTODO',
    'END:VCALENDAR',
  ]
    .filter(Boolean)
    .join('\r\n');

  return { ical, uid };
}

/**
 * Met à jour un iCal existant : statut complété ou non.
 * Renvoie l'iCal modifié (remplace STATUS, PERCENT-COMPLETE, COMPLETED, LAST-MODIFIED).
 */
export function setCompleted(ical: string, completed: boolean): string {
  const now = iCalNow();
  let updated = ical;

  // Update STATUS
  updated = updated.replace(/^STATUS:.*$/m, `STATUS:${completed ? 'COMPLETED' : 'NEEDS-ACTION'}`);

  // Update PERCENT-COMPLETE
  if (updated.match(/^PERCENT-COMPLETE:/m)) {
    updated = updated.replace(/^PERCENT-COMPLETE:.*$/m, `PERCENT-COMPLETE:${completed ? 100 : 0}`);
  } else {
    updated = updated.replace(/^END:VTODO/m, `PERCENT-COMPLETE:${completed ? 100 : 0}\r\nEND:VTODO`);
  }

  // Add COMPLETED timestamp if needed
  if (completed) {
    if (updated.match(/^COMPLETED:/m)) {
      updated = updated.replace(/^COMPLETED:.*$/m, `COMPLETED:${now}`);
    } else {
      updated = updated.replace(/^END:VTODO/m, `COMPLETED:${now}\r\nEND:VTODO`);
    }
  } else {
    updated = updated.replace(/^COMPLETED:.*\r?\n/m, '');
  }

  // Update LAST-MODIFIED
  updated = updated.replace(/^LAST-MODIFIED:.*$/m, `LAST-MODIFIED:${now}`);

  return updated;
}

/**
 * Remplace le SUMMARY (titre) d'un iCal existant.
 * Renvoie l'iCal modifié (remplace SUMMARY et met à jour LAST-MODIFIED).
 */
export function setSummary(ical: string, summary: string): string {
  return ical
    .replace(/^SUMMARY:.*$/m, `SUMMARY:${summary}`)
    .replace(/^LAST-MODIFIED:.*$/m, `LAST-MODIFIED:${iCalNow()}`);
}

/** Horodatage au format iCal : YYYYMMDDTHHMMSSZ */
export function iCalNow(): string {
  return new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
}

/**
 * Get priority label and color
 */
export function getPriorityInfo(priority?: number): { label: string; color: string } {
  if (!priority || priority === 0) return { label: 'Aucune', color: '#3D5068' };
  if (priority <= 3) return { label: 'Haute', color: '#EF4444' };
  if (priority <= 6) return { label: 'Moyenne', color: '#F59E0B' };
  return { label: 'Basse', color: '#22C55E' };
}

/**
 * Format a CalDAV date string to readable format
 */
export function formatDueDate(dateStr?: string): string | undefined {
  if (!dateStr) return undefined;
  // DATE format: YYYYMMDD or YYYYMMDDTHHMMSSZ
  const clean = dateStr.replace(/[TZ]/g, '').replace(/;.*$/, '');
  const year = clean.substring(0, 4);
  const month = clean.substring(4, 6);
  const day = clean.substring(6, 8);
  return `${day}/${month}/${year}`;
}
