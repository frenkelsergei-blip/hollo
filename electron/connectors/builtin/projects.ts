import { HolloConnector } from '../types';
import { getStore } from '../../store';
import { CodingTool } from '../../engine/codingAgents';
import {
  askProject, availableTools, continueJob, listLocalProjects, listProjects, removeWorktree, renameProject, rescanProject, setProjectVisibility, startJob, stopJob,
} from '../../engine/codingJobs';

const TOOL_OPTIONS = ['claude', 'codex', 'antigravity', 'local'];

/**
 * Your projects: what's in your projects folder and on GitHub, their status, questions about them,
 * and coding jobs (Claude Code, Codex, Antigravity or a local model) that work on a branch of their own.
 */
export const projectsConnector: HolloConnector = {
  id: 'projects',
  name: 'Projects',
  category: 'productivity',
  tier: 'official',
  description: 'All your projects in one place (this computer + GitHub): status, questions about the code, and coding jobs run by Claude Code, Codex, Antigravity or a local model on a separate branch.',
  sidebarView: { id: 'projects', label: 'Projects' },
  configSchema: [
    { key: 'defaultTool', label: 'Coding agent when you don’t name one', type: 'select', options: TOOL_OPTIONS },
    { key: 'localModel', label: 'Local model for coding jobs (LM Studio model id, used through Codex)', type: 'text', placeholder: 'qwen3-coder-30b' },
    { key: 'antigravityAllowAll', label: 'Antigravity may run every command without asking (risky)', type: 'boolean' },
  ],
  actions: [
    { name: 'list_projects', permission: 'read', description: 'List the user’s projects with git status, GitHub and running coding jobs' },
    { name: 'ask_project', permission: 'read', description: 'Answer a question about one project from its code and history', paramsSchema: { project: 'string', question: 'string', via: 'string? (local|cloud|claude|codex)' } },
    { name: 'list_jobs', permission: 'read', description: 'List recent coding jobs and their status' },
    { name: 'start_job', permission: 'destructive', description: 'Start a coding agent on a project, on a new branch in a separate folder', paramsSchema: { project: 'string', task: 'string', tool: 'string? (claude|codex|antigravity|local)', model: 'string? (agent model ID)', reasoningEffort: 'string? (low|medium|high, Claude Code or Codex)' } },
    { name: 'continue_job', permission: 'write', description: 'Give a finished or stopped coding job another instruction', paramsSchema: { jobId: 'string', message: 'string' } },
    { name: 'stop_job', permission: 'write', description: 'Stop a running coding job', paramsSchema: { jobId: 'string' } },
    { name: 'remove_worktree', permission: 'write', description: 'Remove a finished job’s folder (its branch stays)', paramsSchema: { jobId: 'string' } },
    { name: 'rename_project', permission: 'write', description: 'Set a custom display name for a project', paramsSchema: { folder: 'string', name: 'string' } },
    { name: 'set_project_visibility', permission: 'write', description: 'Include or hide a local folder in your Projects view', paramsSchema: { folder: 'string', visible: 'boolean' } },
    { name: 'rescan_project', permission: 'write', description: 'Re-analyze a project with AI and refresh its summary', paramsSchema: { folder: 'string' } },
  ],
  promptInstructions: () => {
    const names = listLocalProjects().slice(0, 30).map((p) => (p.title && p.title !== p.folder ? `${p.title} (${p.folder})` : p.folder));
    const tools = Object.entries(availableTools()).filter(([, ok]) => ok).map(([t]) => t);
    return [
      names.length ? `The user's projects: ${names.join(', ')}.` : '',
      tools.length ? `Coding agents on this computer: ${tools.join(', ')}. To build, fix or change code in a project, use projects.start_job (it asks the user first).` : '',
      'For questions about a project (what it does, what changed, where something is), use projects.ask_project. Use projects.list_jobs to check recent or running coding jobs.',
    ].filter(Boolean);
  },
  async healthCheck() {
    const tools = Object.entries(availableTools()).filter(([t, ok]) => ok && t !== 'local').map(([t]) => t);
    const count = listLocalProjects().length;
    if (!count) return { status: 'configured', detail: 'Set your projects folder in Settings → Brain.' };
    return { status: 'online', detail: `${count} projects · ${tools.length ? `agents: ${tools.join(', ')}` : 'no coding agent installed'}` };
  },
  async execute(action, params) {
    const str = (k: string) => String(params[k] ?? '').trim();
    switch (action) {
      case 'list_projects': {
        const data = await listProjects(Boolean(params.refresh));
        return { ok: true, summary: `${data.projects.length} projects on this computer${data.githubOnly.length ? `, ${data.githubOnly.length} more on GitHub` : ''}`, data };
      }
      case 'ask_project': {
        const via = (['local', 'cloud', 'claude', 'codex'].includes(str('via')) ? str('via') : 'local') as 'local' | 'cloud' | 'claude' | 'codex';
        const r = await askProject(str('project'), str('question'), via);
        return { ok: r.ok, summary: r.answer, data: r };
      }
      case 'list_jobs': {
        const jobs = (getStore().getState().codingJobs || []).slice(0, 10).map((j) => ({ id: j.id, project: j.project, tool: j.tool, status: j.status, task: j.task.slice(0, 160), branch: j.branch, startedAt: j.startedAt }));
        return { ok: true, summary: jobs.length ? `${jobs.length} recent jobs` : 'No coding jobs yet', data: jobs };
      }
      case 'start_job': {
        const tool = str('tool') as CodingTool | 'local' | '';
        const r = await startJob({
          project: str('project'), task: str('task'), tool: tool || undefined, conversationId: str('conversationId') || undefined,
          model: params.model, reasoningEffort: params.reasoningEffort,
        });
        return { ok: r.ok, summary: r.summary, data: r.job ? { jobId: r.job.id, branch: r.job.branch } : undefined };
      }
      case 'continue_job':
        return continueJob(str('jobId'), str('message'));
      case 'stop_job':
        return stopJob(str('jobId'));
      case 'remove_worktree':
        return removeWorktree(str('jobId'));
      case 'rename_project':
        return renameProject(str('folder'), str('name'));
      case 'set_project_visibility':
        return setProjectVisibility(str('folder'), params.visible !== false);
      case 'rescan_project':
        return rescanProject(str('folder'));
      default:
        return { ok: false, summary: `Unknown action ${action}` };
    }
  },
};
