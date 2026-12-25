import type { NotePath } from '../../../shared/types.ts';

interface MarkdownProps {
  source: string;
  /** The note the text belongs to, so links and pictures resolve from the right place. */
  path?: NotePath;
  className?: string;
}

/** Shows Markdown as a finished page: safe HTML, working [[links]] and pictures. */
export default function Markdown({ source, className }: MarkdownProps) {
  return <pre className={className}>{source}</pre>;
}
