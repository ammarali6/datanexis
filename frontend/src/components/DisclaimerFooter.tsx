type DisclaimerFooterProps = {
  disclaimer?: string;
  datasetVersion?: string;
  asOfUtc?: string;
  source?: string;
};

const DEFAULT_DISCLAIMER =
  "For educational use only. This dashboard presents historical calculations and is not financial advice.";

export function DisclaimerFooter({
  disclaimer,
  datasetVersion,
  asOfUtc,
  source,
}: DisclaimerFooterProps) {
  return (
    <footer className="app-footer">
      <p className="footer-disclaimer">{disclaimer ?? DEFAULT_DISCLAIMER}</p>
      <div className="footer-meta">
        <span>Source: {source ?? "DATANEXIS Backend"}</span>
        <span>Dataset: {datasetVersion ?? "—"}</span>
        <span>As-of (UTC): {asOfUtc ?? "—"}</span>
      </div>
    </footer>
  );
}
