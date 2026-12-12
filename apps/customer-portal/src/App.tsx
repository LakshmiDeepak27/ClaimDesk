import { useEffect, useState } from "react";

interface Health {
  status: string;
  service: string;
  database: string;
  timestamp: string;
}

export default function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<Health>;
      })
      .then(setHealth)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "unknown error"),
      );
  }, []);

  return (
    <main>
      <h1>Claimora — Customer Portal</h1>
      <p>File and track your motor insurance claims.</p>

      <section>
        <h2>Backend status</h2>
        {error && <p className="error">API unreachable: {error}</p>}
        {!error && !health && <p>Checking…</p>}
        {health && (
          <ul>
            <li>
              API: <strong>{health.status}</strong> ({health.service})
            </li>
            <li>
              Database: <strong>{health.database}</strong>
            </li>
            <li>Server time: {health.timestamp}</li>
          </ul>
        )}
      </section>
    </main>
  );
}
