/**
 * Service CalDAV : communication réseau avec le serveur Nextcloud.
 * La logique iCal/iCalendrier vit dans icalService.ts, les parsers XML dans xmlUtils.ts.
 * Ce module réexporte aussi les types et helpers purs (calDavService reste l'API publique).
 */

import { NextcloudCredentials } from './authService';
import { Task, TaskList } from './taskTypes';
import { splitResponses, extractXmlValue } from './xmlUtils';
import { parseVTodo, buildVTodo, setCompleted, setSummary } from './icalService';

export { getPriorityInfo, formatDueDate } from './icalService';
export type { Task, TaskList } from './taskTypes';

function getBasicAuth(creds: NextcloudCredentials): string {
  return 'Basic ' + btoa(`${creds.loginName}:${creds.appPassword}`);
}

function getCalDavBase(creds: NextcloudCredentials): string {
  return `${creds.serverUrl}/remote.php/dav`;
}

/**
 * Fetch all task lists (calendars with VTODO component) for the user
 */
export async function fetchTaskLists(creds: NextcloudCredentials): Promise<TaskList[]> {
  const url = `${getCalDavBase(creds)}/calendars/${creds.loginName}/`;

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<d:propfind xmlns:d="DAV:" xmlns:cs="http://calendarserver.org/ns/" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:nc="http://nextcloud.com/ns">
  <d:prop>
    <d:displayname/>
    <d:resourcetype/>
    <cs:getctag/>
    <c:supported-calendar-component-set/>
    <nc:calendar-color/>
    <d:current-user-privilege-set/>
  </d:prop>
</d:propfind>`;

  const response = await fetch(url, {
    method: 'PROPFIND',
    headers: {
      Authorization: getBasicAuth(creds),
      Depth: '1',
      'Content-Type': 'application/xml; charset=utf-8',
    },
    body,
  });

  if (!response.status.toString().startsWith('2') && response.status !== 207) {
    throw new Error(`Erreur CalDAV: ${response.status}`);
  }

  const xml = await response.text();
  const responses = splitResponses(xml);
  const lists: TaskList[] = [];

  for (const resp of responses) {
    // Check if it supports VTODO
    const hasTodo = resp.toLowerCase().includes('vtodo');
    if (!hasTodo) continue;

    // Extract href
    const hrefMatch = resp.match(/<(?:d:|D:)?href[^>]*>([\s\S]*?)<\/(?:d:|D:)?href>/i);
    if (!hrefMatch) continue;
    const href = hrefMatch[1].trim();

    // Skip the principal resource (root calendar collection)
    if (href.endsWith(`/calendars/${creds.loginName}/`)) continue;

    const displayName = extractXmlValue(resp, 'displayname') || href.split('/').filter(Boolean).pop() || 'Sans nom';
    const colorRaw = extractXmlValue(resp, 'calendar-color');
    const color = colorRaw ? colorRaw.substring(0, 7) : undefined; // strip alpha

    const id = href.split('/').filter(Boolean).pop() || href;

    lists.push({
      id,
      url: `${creds.serverUrl}${href}`,
      displayName,
      color,
    });
  }

  return lists;
}

/**
 * Fetch all tasks (VTODO) from a specific task list
 */
export async function fetchTasks(
  creds: NextcloudCredentials,
  listUrl: string
): Promise<Task[]> {
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:getetag/>
    <c:calendar-data/>
  </d:prop>
  <c:filter>
    <c:comp-filter name="VCALENDAR">
      <c:comp-filter name="VTODO"/>
    </c:comp-filter>
  </c:filter>
</c:calendar-query>`;

  const response = await fetch(listUrl, {
    method: 'REPORT',
    headers: {
      Authorization: getBasicAuth(creds),
      Depth: '1',
      'Content-Type': 'application/xml; charset=utf-8',
    },
    body,
  });

  if (response.status !== 207 && !response.status.toString().startsWith('2')) {
    throw new Error(`Erreur récupération tâches: ${response.status}`);
  }

  const xml = await response.text();
  const responses = splitResponses(xml);
  const tasks: Task[] = [];

  for (const resp of responses) {
    const calData = extractXmlValue(resp, 'calendar-data');
    if (!calData) continue;

    const hrefMatch = resp.match(/<(?:d:|D:)?href[^>]*>([\s\S]*?)<\/(?:d:|D:)?href>/i);
    if (!hrefMatch) continue;
    const href = hrefMatch[1].trim();

    const task = parseVTodo(calData, `${creds.serverUrl}${href}`, listUrl);
    if (task) tasks.push(task);
  }

  return tasks;
}

/**
 * Create a new task in a task list
 */
export async function createTask(
  creds: NextcloudCredentials,
  listUrl: string,
  task: {
    summary: string;
    description?: string;
    priority?: number;
    due?: string;
  }
): Promise<void> {
  const { ical, uid } = buildVTodo(task);

  const taskUrl = `${listUrl.replace(/\/$/, '')}/${uid}.ics`;

  const response = await fetch(taskUrl, {
    method: 'PUT',
    headers: {
      Authorization: getBasicAuth(creds),
      'Content-Type': 'text/calendar; charset=utf-8',
    },
    body: ical,
  });

  if (!response.ok && response.status !== 201 && response.status !== 204) {
    throw new Error(`Erreur création tâche: ${response.status}`);
  }
}

/**
 * Update task status (toggle complete)
 */
export async function updateTaskStatus(
  creds: NextcloudCredentials,
  task: Task,
  completed: boolean
): Promise<void> {
  const getResponse = await fetch(task.url, {
    method: 'GET',
    headers: {
      Authorization: getBasicAuth(creds),
    },
  });

  if (!getResponse.ok) throw new Error(`Erreur récupération: ${getResponse.status}`);

  const ical = await getResponse.text();
  const updated = setCompleted(ical, completed);

  const putResponse = await fetch(task.url, {
    method: 'PUT',
    headers: {
      Authorization: getBasicAuth(creds),
      'Content-Type': 'text/calendar; charset=utf-8',
    },
    body: updated,
  });

  if (!putResponse.ok && putResponse.status !== 201 && putResponse.status !== 204) {
    throw new Error(`Erreur mise à jour: ${putResponse.status}`);
  }
}

/**
 * Rename a task (update its SUMMARY)
 */
export async function renameTask(
  creds: NextcloudCredentials,
  task: Task,
  summary: string
): Promise<void> {
  const getResponse = await fetch(task.url, {
    method: 'GET',
    headers: {
      Authorization: getBasicAuth(creds),
    },
  });

  if (!getResponse.ok) throw new Error(`Erreur récupération: ${getResponse.status}`);

  const ical = await getResponse.text();
  const updated = setSummary(ical, summary);

  const putResponse = await fetch(task.url, {
    method: 'PUT',
    headers: {
      Authorization: getBasicAuth(creds),
      'Content-Type': 'text/calendar; charset=utf-8',
    },
    body: updated,
  });

  if (!putResponse.ok && putResponse.status !== 201 && putResponse.status !== 204) {
    throw new Error(`Erreur renommage: ${putResponse.status}`);
  }
}

/**
 * Delete a task
 */
export async function deleteTask(
  creds: NextcloudCredentials,
  taskUrl: string
): Promise<void> {
  const response = await fetch(taskUrl, {
    method: 'DELETE',
    headers: {
      Authorization: getBasicAuth(creds),
    },
  });

  if (!response.ok && response.status !== 204) {
    throw new Error(`Erreur suppression: ${response.status}`);
  }
}

/**
 * Create a new task list (calendar) via CalDAV MKCALENDAR
 */
export async function createTaskList(
  creds: NextcloudCredentials,
  name: string,
  color?: string
): Promise<TaskList> {
  const slug = name
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // strip accents
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    || `list-${Date.now()}`;

  const calUrl = `${creds.serverUrl}/remote.php/dav/calendars/${creds.loginName}/${slug}/`;

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<c:mkcalendar xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:nc="http://nextcloud.com/ns" xmlns:oc="http://owncloud.org/ns">
  <d:set>
    <d:prop>
      <d:displayname>${name}</d:displayname>
      <c:supported-calendar-component-set>
        <c:comp name="VTODO"/>
      </c:supported-calendar-component-set>
      ${color ? `<nc:calendar-color>${color}FF</nc:calendar-color>` : ''}
    </d:prop>
  </d:set>
</c:mkcalendar>`;

  const response = await fetch(calUrl, {
    method: 'MKCALENDAR',
    headers: {
      Authorization: getBasicAuth(creds),
      'Content-Type': 'application/xml; charset=utf-8',
    },
    body,
  });

  // 201 Created or 405 already exists
  if (response.status !== 201 && response.status !== 200) {
    if (response.status === 405) {
      throw new Error(`Une liste nommée "${name}" existe déjà.`);
    }
    throw new Error(`Erreur création liste: ${response.status}`);
  }

  return {
    id: slug,
    url: calUrl,
    displayName: name,
    color: color ?? undefined,
  };
}

/**
 * Delete a task list (calendar)
 */
export async function deleteTaskList(
  creds: NextcloudCredentials,
  listUrl: string
): Promise<void> {
  const response = await fetch(listUrl, {
    method: 'DELETE',
    headers: {
      Authorization: getBasicAuth(creds),
    },
  });

  if (!response.ok && response.status !== 204) {
    throw new Error(`Erreur suppression liste: ${response.status}`);
  }
}
