import { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Loader2, Send, Settings2, Trash2 } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { cn } from '../utils';
import { useHub } from '../store/HubContext';
import { ActionMenu } from './RowActionMenu';
import { useToast } from './Dialog';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  via?: string;
}

interface ChatResponse {
  ok: boolean;
  reply: string;
  via: string;
  model?: string;
}

const STARTERS = [
  'When is the next milestone?',
  'Give me a list of my deliverables',
  'What risks need attention?',
  'Summarize current program status',
];

const errorText = (reason: unknown) => reason instanceof ApiError ? String(reason.data?.error || reason.message) : String(reason);
const storageKey = (username: string) => `hub_chat:${username}`;

function readMessages(username: string): ChatMessage[] {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(storageKey(username)) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(message => message && (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string').slice(-40);
  } catch {
    return [];
  }
}

function InlineText({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*\n]+\*\*)/g).map((part, index) => part.startsWith('**') && part.endsWith('**') ? <strong key={index} className="font-bold text-inherit">{part.slice(2, -2)}</strong> : <span key={index}>{part}</span>)}</>;
}

function MessageContent({ content }: { content: string }) {
  return <div className="min-w-0 space-y-1">{content.split('\n').map((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={index} className="h-1" />;
    const bullet = /^[-•]\s+/.test(trimmed);
    const text = bullet ? trimmed.replace(/^[-•]\s+/, '') : trimmed;
    return <div key={index} className={cn('flex min-w-0 items-start gap-1.5 break-words [overflow-wrap:anywhere]', line.startsWith('  ') && 'pl-3')}>
      {bullet && <span aria-hidden="true" className="shrink-0">•</span>}
      <div className="min-w-0 flex-1"><InlineText text={text} /></div>
    </div>;
  })}</div>;
}

function MistralMark() {
  return <svg viewBox="0 0 24 24" className="h-8 w-8 shrink-0 text-orange-500" fill="currentColor" aria-hidden="true"><rect x="2" y="3" width="20" height="3" rx="0.5" /><rect x="2" y="8" width="15" height="3" rx="0.5" /><rect x="7" y="13" width="15" height="3" rx="0.5" /><rect x="2" y="18" width="12" height="3" rx="0.5" /></svg>;
}

export default function HubChatBox({ programId }: { programId?: string }) {
  const { state, dispatch } = useHub();
  const toast = useToast();
  const username = state.me?.username || '';
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeUser, setActiveUser] = useState('');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [configured, setConfigured] = useState(false);
  const [engineDetail, setEngineDetail] = useState('Mistral AI');
  const threadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!username) return;
    setMessages(readMessages(username));
    setActiveUser(username);
    setError('');
  }, [username]);

  useEffect(() => {
    if (!username || activeUser !== username) return;
    try {
      sessionStorage.setItem(storageKey(username), JSON.stringify(messages.slice(-40)));
    } catch {}
  }, [messages, username, activeUser]);

  useEffect(() => {
    let active = true;
    api<{ configured: boolean; model: string }>('/chat').then(status => {
      if (!active) return;
      setConfigured(status.configured);
      setEngineDetail(status.model || 'Mistral AI');
    }).catch(() => { if (active) setConfigured(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const thread = threadRef.current;
    if (thread) thread.scrollTop = thread.scrollHeight;
  }, [messages, loading]);

  const copyThread = useCallback(async () => {
    if (!messages.length) return;
    const markdown = [
      '# Ask The Hub — Chat',
      '',
      `Program: ${programId || 'active program'}`,
      ...messages.flatMap(message => ['', `## ${message.role === 'user' ? 'You' : 'Mistral AI'}`, message.content]),
      '',
    ].join('\n');
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable in this browser');
      await navigator.clipboard.writeText(markdown);
      toast.push('success', 'Chat copied to clipboard');
    } catch (reason) {
      toast.push('error', errorText(reason));
    }
  }, [messages, programId, toast]);

  const sendMessage = async (override?: string) => {
    const text = (override ?? input).trim();
    if (!text || loading || !username) return;
    const history = messages.slice(-6).map(message => ({ role: message.role, content: message.content }));
    setMessages(current => [...current, { role: 'user', content: text }]);
    setInput('');
    setError('');
    setLoading(true);
    try {
      const result = await api<ChatResponse>('/chat', 'POST', { message: text, program_id: programId || undefined, history });
      setMessages(current => [...current, { role: 'assistant', content: result.reply, via: result.model || result.via }]);
      setConfigured(true);
      setEngineDetail(result.model || result.via);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setLoading(false);
    }
  };

  const clearConversation = () => {
    setMessages([]);
    setError('');
    if (username) {
      try { sessionStorage.removeItem(storageKey(username)); } catch {}
    }
  };

  const configureMistral = () => {
    dispatch({ type: 'setView', view: 'settings' });
    window.setTimeout(() => window.dispatchEvent(new CustomEvent('hub:open-settings', { detail: 'mistral' })), 0);
  };

  const actions = [
    { label: 'Clear conversation', icon: Trash2, onClick: clearConversation, disabled: loading || messages.length === 0 },
    ...(state.me?.role === 'admin' ? [{ label: 'Configure Mistral AI →', icon: Settings2, divider: true, onClick: configureMistral }] : []),
  ];

  return (
    <section aria-label="Ask The Hub" className="glass-panel w-full min-w-0 max-w-full overflow-hidden rounded-[24px] p-3 sm:p-4">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <MistralMark />
          <h2 className="truncate text-sm font-extrabold text-navy">Ask The Hub</h2>
        </div>
        <span title={engineDetail} className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[9px] font-bold', configured ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-100 text-slate-600')}>
          <span className={cn('h-1.5 w-1.5 rounded-full', configured ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.9)]' : 'bg-slate-400')} />• Mistral AI
        </span>
        <span className="flex-1" />
        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" onClick={() => void copyThread()} disabled={!messages.length} aria-label="Copy to Mistral" className="btn-glass inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[10px] font-bold disabled:opacity-40"><Copy size={13} />Copy to Mistral</button>
          <div className="rounded-full border border-line bg-[var(--surface-soft)] shadow-sm backdrop-blur-md"><ActionMenu label="Ask The Hub actions" actions={actions} /></div>
        </div>
      </div>

      <div className="mt-3 flex min-w-0 flex-wrap gap-1.5" aria-label="Starter prompts">
        {STARTERS.map(starter => <button key={starter} type="button" disabled={loading || !username} onClick={() => void sendMessage(starter)} className="btn-glass max-w-full whitespace-normal break-words px-2.5 py-1 text-left text-[9px] font-semibold leading-4 disabled:opacity-40">{starter}</button>)}
      </div>

      {(messages.length > 0 || loading) && <div ref={threadRef} className="mt-3 max-h-72 min-w-0 space-y-2 overflow-y-auto overflow-x-hidden overscroll-contain rounded-2xl border border-line bg-[var(--surface-soft)] p-2" aria-live="polite">
        {messages.map((message, index) => <div key={index} className={cn('relative min-w-0 max-w-full rounded-2xl px-3 py-2 pr-9 text-[11px] leading-5', message.role === 'user' ? 'ml-6 bg-blue-600 text-white sm:ml-16' : 'glass-recess mr-2 text-slate-700 sm:mr-10')}>
          <div className={cn('mb-0.5 text-[9px] font-bold uppercase tracking-wide', message.role === 'user' ? 'text-white/70' : 'text-slate-400')}>{message.role === 'user' ? 'You' : 'Mistral AI'}</div>
          <div className="min-w-0 break-words [overflow-wrap:anywhere]"><MessageContent content={message.content} /></div>
          {message.role === 'assistant' && message.via && <div className="mt-1 truncate text-[8px] text-slate-400" title={message.via}>Mistral AI · {message.via}</div>}
          <button type="button" onClick={() => void copyThread()} aria-label={`Copy chat thread from ${message.role === 'user' ? 'your' : 'Mistral AI'} message`} title="Copy chat thread" className={cn('absolute right-1.5 top-1.5 rounded-md p-1 focus:outline-none focus:ring-2 focus:ring-blue-500/40', message.role === 'user' ? 'text-white/70 hover:bg-white/10 hover:text-white' : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-700')}><Copy size={12} /></button>
        </div>)}
        {loading && <div role="status" className="glass-recess mr-2 animate-pulse rounded-2xl px-3 py-3 sm:mr-10"><div className="h-2 w-28 rounded bg-slate-300/70" /><div className="mt-2 h-2 w-4/5 max-w-64 rounded bg-slate-300/50" /><span className="sr-only">Mistral AI is thinking…</span></div>}
      </div>}

      {error && <div role="alert" className="mt-2 break-words rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-700">{error}</div>}
      <form className="mt-3 flex min-w-0 items-center gap-1 rounded-2xl border border-line bg-[var(--surface-soft)] p-1.5 focus-within:ring-2 focus-within:ring-blue-500/30" onSubmit={event => { event.preventDefault(); void sendMessage(); }}>
        <button type="button" onClick={() => void copyThread()} disabled={!messages.length} aria-label="Copy chat thread from input bar" title="Copy chat thread" className="shrink-0 rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:opacity-30"><Copy size={14} /></button>
        <input aria-label="Message Ask The Hub" value={input} maxLength={4000} disabled={loading || !username} onChange={event => setInput(event.target.value)} placeholder="Ask about milestones, your deliverables, risks, or projects…" className="h-10 min-w-0 flex-1 rounded-full bg-transparent px-2 text-[11px] disabled:opacity-60" />
        <button type="submit" aria-label="Send message to Mistral AI" disabled={loading || !username || !input.trim()} className="btn-glass-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-full disabled:opacity-40">{loading ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}</button>
      </form>
    </section>
  );
}
