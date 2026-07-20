import { AlertCircle } from "lucide-react";

export type AppErrorItem = {
  source: string;
  message: string;
};

export function AppErrorSummary({ errors }: { errors: AppErrorItem[] }) {
  const uniqueErrors = errors.filter(
    (error, index) => error.message && errors.findIndex((candidate) => candidate.message === error.message) === index
  );
  if (uniqueErrors.length === 0) return null;

  return (
    <section className="error-summary" role="alert" aria-label="Problemas detectados">
      <AlertCircle size={18} />
      <div>
        {uniqueErrors.map((error) => (
          <p key={`${error.source}-${error.message}`}>
            <strong>{error.source}:</strong> {error.message}
          </p>
        ))}
      </div>
    </section>
  );
}
