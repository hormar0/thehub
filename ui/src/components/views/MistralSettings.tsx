import { useCallback, useEffect, useState } from 'react';
import { KeyRound, PlugZap, Save } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { Card, ErrorState, LoadingState, inputCls } from '../ui';
import { FormField, useToast } from '../Dialog';

interface MistralConfig {
  api_key: string;
  model: string;
  base_url: string;
  enabled: number | boolean;
  configured?: boolean;
}

const MODELS = ['mistral-large-latest', 'mistral-medium-latest', 'mistral-small-latest'];
const errorText = (reason: unknown) => reason instanceof ApiError ? String(reason.data?.error || reason.message) : String(reason);

export default function MistralSettings() {
  const toast = useToast();
  const [config, setConfig] = useState<MistralConfig | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'save' | 'test' | ''>('');

  const load = useCallback(async () => {
    try {
      const result = await api<MistralConfig>('/mistral');
      setConfig({ ...result, model: result.model || 'mistral-large-latest', base_url: result.base_url || 'https://api.mistral.ai/v1' });
      setApiKey('');
      setError('');
    } catch (reason) {
      setError(errorText(reason));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!config) return;
    setBusy('save');
    setError('');
    try {
      await api('/mistral/save', 'POST', {
        enabled: Boolean(config.enabled),
        api_key: apiKey,
        model: config.model,
        base_url: config.base_url,
      });
      toast.push('success', 'Mistral AI settings saved');
      await load();
    } catch (reason) {
      const message = errorText(reason);
      setError(message);
      toast.push('error', message);
    } finally {
      setBusy('');
    }
  };

  const testConnection = async () => {
    setBusy('test');
    setError('');
    try {
      const result = await api<{ model: string; reply: string }>('/mistral/test', 'POST', {});
      toast.push('success', `Connection successful · ${result.model} · ${result.reply}`);
    } catch (reason) {
      const message = errorText(reason);
      setError(message);
      toast.push('error', message);
    } finally {
      setBusy('');
    }
  };

  if (!config) return error ? <ErrorState message={error} /> : <LoadingState label="Loading Mistral AI settings…" />;

  return (
    <Card className="w-full min-w-0 p-4 sm:p-5">
      <div className="mb-4 flex min-w-0 items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy text-white"><KeyRound size={18} /></span>
        <div className="min-w-0"><h3 className="text-sm font-bold text-navy">Mistral AI</h3><p className="mt-0.5 break-words text-[11px] leading-5 text-slate-500">Connect Ask The Hub to Mistral AI. Without a connection, chat uses the live local Hub engine.</p></div>
      </div>
      {error && <div className="mb-3"><ErrorState message={error} /></div>}
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
        <label className="flex items-center gap-2 rounded-xl border border-line p-3 text-xs font-semibold text-slate-700 lg:col-span-2">
          <input aria-label="Enable Mistral AI" type="checkbox" checked={Boolean(config.enabled)} onChange={event => setConfig({ ...config, enabled: event.target.checked })} />
          Enable Mistral AI for Hub chat
        </label>
        <FormField label="API Key">
          <input aria-label="Mistral API Key" type="password" autoComplete="new-password" value={apiKey} onChange={event => setApiKey(event.target.value)} placeholder={config.api_key ? 'Leave blank to keep the saved key' : 'Enter a Mistral API key'} className={inputCls + ' py-2 text-xs'} />
          <span className="mt-1 block break-words text-[10px] text-slate-500">{config.api_key ? `Saved key: ${config.api_key} · leave blank to preserve it` : 'No API key is saved yet.'}</span>
        </FormField>
        <FormField label="Model">
          <select aria-label="Mistral model" value={config.model} onChange={event => setConfig({ ...config, model: event.target.value })} className={inputCls + ' py-2 text-xs'}>{MODELS.map(model => <option key={model} value={model}>{model}</option>)}</select>
        </FormField>
        <div className="lg:col-span-2"><FormField label="Base URL"><input aria-label="Mistral Base URL" type="url" required value={config.base_url} onChange={event => setConfig({ ...config, base_url: event.target.value })} className={inputCls + ' py-2 text-xs'} /></FormField></div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" disabled={Boolean(busy)} onClick={() => void save()} className="btn-glass-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-40"><Save size={13} />{busy === 'save' ? 'Saving…' : 'Save'}</button>
        <button type="button" disabled={Boolean(busy)} onClick={() => void testConnection()} className="btn-glass inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-40"><PlugZap size={13} />{busy === 'test' ? 'Testing…' : 'Test Connection'}</button>
        <span className="text-[10px] text-slate-500">Test uses the last saved configuration.</span>
      </div>
    </Card>
  );
}
