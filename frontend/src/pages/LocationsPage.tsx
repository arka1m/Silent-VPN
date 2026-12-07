import React, { useEffect, useState } from 'react';
import { AlertTriangle, Globe2, Server } from 'lucide-react';
import { PLANNED_SERVER_LOCATIONS } from '../data/vpnCatalog';
import { StatusBadge } from '../components/StatusBadge';
import { WorldMap } from '../components/WorldMap';
import { fetchServers } from '../services/apiClient';
import type { ServerLocation } from '../types/vpn';

export const LocationsPage: React.FC = () => {
  const [locations, setLocations] = useState<ServerLocation[]>(PLANNED_SERVER_LOCATIONS);
  const [apiSynced, setApiSynced] = useState(false);
  const [selected, setSelected] = useState<ServerLocation | null>(PLANNED_SERVER_LOCATIONS[0]);
  const [tierFilter, setTierFilter] = useState<'all' | 'free' | 'premium'>('all');

  useEffect(() => {
    fetchServers()
      .then((rows) => {
        if (rows.length > 0) {
          setLocations(rows);
          setSelected(rows[0]);
          setApiSynced(true);
        }
      })
      .catch(() => setApiSynced(false));
  }, []);

  const filteredLocations =
    tierFilter === 'all' ? locations : locations.filter((l) => l.tier === tierFilter);

  return (
    <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-[#00ff88]">
            Global Network Plan {apiSynced ? '· Synced with Backend' : ''}
          </p>
          <h1 className="mt-2 text-4xl font-extrabold tracking-tight text-white">
            Planned Launch Server Locations
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-zinc-300">
            Initial deployment targets five strategic regions. Locations transition from{' '}
            <span className="font-mono text-amber-300">PLANNED</span> to{' '}
            <span className="font-mono text-[#00ff88]">ONLINE</span> only after actual Ubuntu
            WireGuard servers send verified Node Agent heartbeats.
          </p>
        </div>

        <div className="flex gap-2">
          {(['all', 'free', 'premium'] as const).map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => setTierFilter(tier)}
              className={`rounded-xl border px-3.5 py-2 font-mono text-xs uppercase transition ${
                tierFilter === tier
                  ? 'border-[#00ff88] bg-[#00ff88]/15 text-[#00ff88]'
                  : 'border-emerald-500/20 bg-[#08120e] text-zinc-400 hover:text-white'
              }`}
            >
              {tier}
            </button>
          ))}
        </div>
      </div>

      {/* Transparency Banner */}
      <div className="mt-6 flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-200">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
        <div>
          <strong>Zero Fabricated Telemetry:</strong> No public IP addresses, latencies, or active
          loads are invented here. Metrics show <code className="font-mono">--</code> until
          WireGuard nodes report real health heartbeats.
        </div>
      </div>

      <div className="mt-8">
        <WorldMap
          locations={filteredLocations}
          selectedId={selected?.id ?? null}
          onSelect={(loc) => setSelected(loc)}
        />
      </div>

      {/* Location Cards */}
      <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {filteredLocations.map((loc) => {
          const isSelected = selected?.id === loc.id;
          return (
            <button
              key={loc.id}
              type="button"
              onClick={() => setSelected(loc)}
              className={`text-left rounded-2xl border p-5 transition ${
                isSelected
                  ? 'border-[#00ff88] bg-[#0b1b14]'
                  : 'border-emerald-500/20 bg-[#08120e] hover:border-emerald-500/45'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Globe2 className="h-5 w-5 text-[#00ff88]" />
                  <div>
                    <h2 className="font-bold text-white">{loc.country}</h2>
                    <p className="text-xs text-zinc-400">{loc.city}</p>
                  </div>
                </div>
                <StatusBadge
                  tone={loc.status === 'online' ? 'online' : 'planned'}
                  label={loc.status === 'online' ? 'Online' : 'Planned'}
                />
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-[#040706] p-3 font-mono text-xs">
                <div>
                  <div className="text-zinc-500">Tier</div>
                  <div className="uppercase text-zinc-200">{loc.tier}</div>
                </div>
                <div>
                  <div className="text-zinc-500">Load</div>
                  <div className="text-zinc-300">
                    {loc.loadPercent !== null ? `${loc.loadPercent}%` : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-zinc-500">Endpoint</div>
                  <div className="truncate text-zinc-300">{loc.endpointHost || 'Pending'}</div>
                </div>
              </div>

              <p className="mt-3 text-xs text-zinc-400">{loc.notes}</p>
            </button>
          );
        })}
      </div>

      {selected && (
        <div className="mt-6 flex items-center justify-between rounded-2xl border border-emerald-500/20 bg-[#08120e] p-5 text-sm">
          <div className="flex items-center gap-3">
            <Server className="h-5 w-5 text-[#00ff88]" />
            <div>
              <span className="font-semibold text-white">
                Selected Node: {selected.country} ({selected.city})
              </span>
              <p className="text-xs text-zinc-400">
                Region ID: <span className="font-mono">{selected.id}</span> · Protocol:{' '}
                {selected.protocol} · Status: {selected.status.toUpperCase()}
              </p>
            </div>
          </div>
          <StatusBadge tone={selected.tier} label={`${selected.tier} tier`} />
        </div>
      )}
    </div>
  );
};
