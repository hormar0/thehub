import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import RowActionMenu from './RowActionMenu';
import { svgToPngBlob, copyPngToClipboard, downloadBlob, todaySlug } from '../lib/chartExport';
import { useToast } from './Dialog';

export default function CopyChartButton({ svgRef, title, slug }: { svgRef: React.RefObject<SVGSVGElement>; title: string; slug: string }) {
  const toast = useToast();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => setDone(false), 1500);
    return () => window.clearTimeout(timer);
  }, [done]);
  const act = async (mode: 'white' | 'transparent' | 'download') => {
    const element = svgRef.current;
    if (!element) {
      toast.push('error', 'Chart is not ready to export');
      return;
    }
    try {
      const blob = await svgToPngBlob(element, { title, background: mode === 'transparent' ? 'transparent' : '#FFFFFF' });
      if (mode === 'download') {
        downloadBlob(blob, `${slug}-${todaySlug()}.png`);
        toast.push('success', 'Hi-res PNG downloaded');
      } else {
        const result = await copyPngToClipboard(blob, `${slug}-${todaySlug()}.png`);
        toast.push('success', result === 'clipboard' ? 'Chart copied — press Ctrl+V in PowerPoint' : 'Clipboard blocked — PNG downloaded instead');
      }
      setDone(true);
    } catch (reason) { toast.push('error', String(reason)); }
  };
  return <RowActionMenu label={`Export ${title}`} actions={[{ label: 'Copy for PPT (2× PNG)', icon: done ? Check : undefined, onClick: () => act('white') }, { label: 'Copy Transparent PNG', onClick: () => act('transparent') }, { label: 'Download PNG (2×)', onClick: () => act('download') }]} />;
}
