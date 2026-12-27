import { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { svgToPngBlob, copyPngToClipboard, downloadBlob, todaySlug } from '../lib/chartExport';
import { useToast } from './Dialog';

export default function CopyChartButton({ svgRef, title, slug }: { svgRef: React.RefObject<SVGSVGElement>; title: string; slug: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const act = async (mode: 'white' | 'transparent' | 'download') => {
    const el = svgRef.current;
    if (!el) return;
    const blob = await svgToPngBlob(el, { title, background: mode === 'transparent' ? 'transparent' : '#FFFFFF' });
    if (mode === 'download') { downloadBlob(blob, `${slug}-${todaySlug()}.png`); toast.push('success', 'Hi-res PNG downloaded'); }
    else {
      const how = await copyPngToClipboard(blob, `${slug}-${todaySlug()}.png`);
      toast.push('success', how === 'clipboard' ? 'Chart copied — press Ctrl+V in PowerPoint' : 'Clipboard blocked — PNG downloaded instead');
    }
    setDone(true); setTimeout(() => setDone(false), 1500); setOpen(false);
  };
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} title="Copy for PPT" className="glass flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold text-slate-600 hover:text-navy">
        {done ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />} Copy PPT
      </button>
      {open && (
        <div className="glass-menu absolute right-0 z-30 mt-1 w-56 p-1.5 text-white">
          <button className="menu-item block w-full rounded-full px-3 py-2 text-left text-[11px]" onClick={() => act('white')}>Copy Image (paste in PowerPoint)</button>
          <button className="menu-item block w-full rounded-full px-3 py-2 text-left text-[11px]" onClick={() => act('transparent')}>Copy Transparent PNG</button>
          <button className="menu-item block w-full rounded-full px-3 py-2 text-left text-[11px]" onClick={() => act('download')}>Download Hi-Res PNG (2x)</button>
        </div>
      )}
    </div>
  );
}
