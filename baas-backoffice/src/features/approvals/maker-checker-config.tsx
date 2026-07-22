import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/api/envelope';
import { useMakerCheckerConfig, useUpdateMakerCheckerConfig, type MakerCheckerConfig as Cfg } from './use-approvals';
import { renderCommandLabel } from './command-renderers';

export function MakerCheckerConfig() {
  const query = useMakerCheckerConfig();
  const update = useUpdateMakerCheckerConfig();
  const [error, setError] = useState<string | null>(null);

  const toggle = async (cfg: Cfg) => {
    setError(null);
    // Inline error is spec-required (viability 409 shown next to the toggle). The global
    // MutationCache toast also fires the same message by design — both surfaces are intentional.
    try {
      await update.mutateAsync({ commandType: cfg.commandType, enabled: !cfg.enabled });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not update configuration');
    }
  };

  const configs = query.data ?? [];

  return (
    <div className="space-y-4">
      <PageHeader title="Maker-Checker Config" />
      <p className="text-sm text-muted">
        Guarding defers a command to four-eyes approval. It applies only to partner-user submitters in production.
      </p>
      {error && <p className="text-sm text-danger">{error}</p>}
      {query.isError ? (
        <p className="px-4 py-10 text-center text-sm text-danger">Couldn't load configuration.</p>
      ) : query.isLoading ? (
        <p className="px-4 py-10 text-center text-sm text-muted">Loading…</p>
      ) : configs.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-muted">No guardable commands.</p>
      ) : (
        <ul className="divide-y divide-border rounded-[var(--radius-control)] border border-border">
          {configs.map((cfg) => (
            <li key={cfg.commandType} className="flex items-center justify-between p-3">
              <span className="font-medium">{renderCommandLabel(cfg.commandType)}</span>
              <Button
                variant={cfg.enabled ? 'default' : 'outline'}
                aria-pressed={cfg.enabled}
                disabled={update.isPending && update.variables?.commandType === cfg.commandType}
                onClick={() => toggle(cfg)}
                aria-label={`${cfg.enabled ? 'Disable' : 'Enable'} ${renderCommandLabel(cfg.commandType)}`}
              >
                {cfg.enabled ? 'Enabled' : 'Disabled'}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
