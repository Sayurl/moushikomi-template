import type { LayoutVariant } from "../../src/form/layout-check";

const PREVIEW_WIDTHS = [375, 1280] as const;
const PREVIEW_THEMES = ["light", "dark"] as const;

interface Props {
  hash: string;
  checked: LayoutVariant[];
  campaignId: string;
}

export function FormPreviewGrid({ hash, checked, campaignId }: Props) {
  return (
    <div className="preview-grid">
      {PREVIEW_WIDTHS.flatMap(width => PREVIEW_THEMES.map(theme => (
        <PreviewCard
          key={`${width}-${theme}`}
          width={width}
          theme={theme}
          hash={hash}
          campaignId={campaignId}
          result={findVariant(checked, width, theme)}
        />
      )))}
    </div>
  );
}

function PreviewCard({ width, theme, hash, result, campaignId }: {
  width: number;
  theme: "light" | "dark";
  hash: string;
  result?: LayoutVariant;
  campaignId: string;
}) {
  const desktop = width === 1280;
  const themeLabel = theme === "light" ? "ライト" : "ダーク";
  const frameClass = desktop ? "preview-frame preview-frame-desktop" : "preview-frame";

  return (
    <section className="preview-card">
      <h3>{width}px・{themeLabel}</h3>
      <div className={frameClass}>
        <iframe
          title={`${width}px ${theme} プレビュー`}
          data-width={width}
          data-theme={theme}
          width={width}
          height={desktop ? 900 : 560}
          src={buildPreviewUrl(width, theme, hash, campaignId)}
        />
      </div>
      {result && <ProblemList problems={result.problems} />}
    </section>
  );
}

function ProblemList({ problems }: { problems: string[] }) {
  if (problems.length === 0) return null;
  return <ul>{problems.map((problem, index) => <li key={index}>{problem}</li>)}</ul>;
}

function findVariant(
  variants: LayoutVariant[],
  width: number,
  theme: "light" | "dark",
): LayoutVariant | undefined {
  return variants.find(variant => variant.width === width && variant.theme === theme);
}

function buildPreviewUrl(width: number, theme: "light" | "dark", hash: string, campaignId: string): string {
  const version = hash ? `&key=${encodeURIComponent(hash)}` : "";
  return `/admin/form/preview?theme=${theme}&width=${width}&check=1&c=${encodeURIComponent(campaignId)}${version}`;
}
