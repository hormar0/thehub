import { useState } from 'react';
import { Check } from 'lucide-react';
import RowActionMenu from './RowActionMenu';
import { svgToPngBlob, copyPngToClipboard, downloadBlob, todaySlug } from '../lib/chartExport';
import { useToast } from './Dialog';

export default function CopyChartButton({ svgRef, title, slug }: { svgRef: React.RefObject<SVGSVGElement>; title: string; slug: string }) {
  const toast = useToast();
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
    setDone(true); setTimeout(() => setDone(false), 1500);
  };
  return (
    <RowActionMenu actions={[
      { label: 'Copy for PPT (2× PNG)', icon: done ? Check : undefined, onClick: () => act('white') },
      { label: 'Copy Transparent PNG', onClick: () => act('transparent') },
      { label: 'Download PNG (2×)', onClick: () => act('download') },
    ]} />
  );
}
