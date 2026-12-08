import React from 'react';
import { SERVER_MAP_COORDS, WORLD_COUNTRY_PATHS, WORLD_GRATICULE_PATH } from '../data/worldMapPaths';
import type { ServerLocation } from '../types/vpn';

interface WorldMapProps {
  locations: ServerLocation[];
  selectedId?: string | null;
  onSelect?: (location: ServerLocation) => void;
}

function resolveCoords(loc: ServerLocation): [number, number] {
  if (loc.id === 'local-dev-01') return [175, 325];
  return SERVER_MAP_COORDS[loc.id] ?? [loc.mapX, loc.mapY];
}

/**
 * Natural Earth vector cartographic world map showing real regional exit hubs,
 * backbone links, and live vs. planned status without deceptive "online" claims.
 */
export const WorldMap: React.FC<WorldMapProps> = ({ locations, selectedId, onSelect }) => {
  const coordsById = Object.fromEntries(locations.map((loc) => [loc.id, resolveCoords(loc)]));
  const backbonePairs: Array<[string, string]> = [
    ['us-nyc-01', 'uk-lon-01'],
    ['uk-lon-01', 'de-fra-01'],
    ['de-fra-01', 'in-bom-01'],
    ['in-bom-01', 'sg-sin-01'],
    ['local-dev-01', 'us-nyc-01'],
  ];

  return (
    <div className="relative w-full overflow-hidden rounded-2xl border border-emerald-500/20 bg-[#050b08] p-4 shadow-[inset_0_0_50px_rgba(0,255,136,0.03)]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
        <span className="font-mono uppercase tracking-wider text-[#00ff88]">
          Global WireGuard &amp; REALITY Topology Map
        </span>
        <div className="flex flex-wrap items-center gap-4 font-mono text-[11px]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#00ff88] shadow-[0_0_8px_#00ff88]" />
            Online / Selected
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Planned Launch Node
          </span>
        </div>
      </div>

      <svg
        viewBox="0 0 1000 460"
        className="h-auto w-full select-none"
        role="img"
        aria-label="Global VPN planned server locations map"
      >
        <defs>
          <radialGradient id="oceanGlow" cx="52%" cy="46%" r="58%">
            <stop offset="0%" stopColor="#091a13" />
            <stop offset="100%" stopColor="#030705" />
          </radialGradient>
          <radialGradient id="nodeBeacon" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#00ff88" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#00ff88" stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="1000" height="460" fill="url(#oceanGlow)" rx="14" />

        {/* Latitude / Longitude Cartographic Graticule */}
        <path
          d={WORLD_GRATICULE_PATH}
          fill="none"
          stroke="rgba(16, 185, 129, 0.08)"
          strokeWidth="0.7"
        />

        {/* Real Natural Earth Country Polygons */}
        <g fill="#0c2017" stroke="#184230" strokeWidth="0.65" strokeLinejoin="round">
          {WORLD_COUNTRY_PATHS.map((d, idx) => (
            <path key={idx} d={d} />
          ))}
        </g>

        {/* Curved Encrypted Backbone Arcs */}
        <g fill="none" stroke="#00ff88" strokeOpacity="0.22" strokeDasharray="4 4" strokeWidth="1.25">
          {backbonePairs.map(([aId, bId]) => {
            const a = coordsById[aId];
            const b = coordsById[bId];
            if (!a || !b) return null;
            const mx = (a[0] + b[0]) / 2;
            const my = (a[1] + b[1]) / 2 - Math.abs(b[0] - a[0]) * 0.12;
            return <path key={`${aId}-${bId}`} d={`M ${a[0]} ${a[1]} Q ${mx} ${my} ${b[0]} ${b[1]}`} />;
          })}
        </g>

        {/* Exit Node Pins & Crisp Callout Pills */}
        {locations.map((loc) => {
          const [cx, cy] = coordsById[loc.id] ?? [loc.mapX, loc.mapY];
          const isSelected = selectedId === loc.id;
          const isOnline = loc.status === 'online';
          const dotColor = isOnline || isSelected ? '#00ff88' : '#fbbf24';
          const labelText = `${loc.countryCode} · ${loc.country}`;
          const labelWidth = labelText.length * 6.4 + 18;

          const labelOffset =
            loc.countryCode === 'GB'
              ? { x: -(labelWidth + 10), y: -22 }
              : loc.countryCode === 'DE'
                ? { x: 11, y: -4 }
                : loc.countryCode === 'US'
                  ? { x: -(labelWidth + 10), y: -10 }
                  : loc.countryCode === 'LO'
                    ? { x: 11, y: -10 }
                    : { x: 11, y: -10 };

          return (
            <g
              key={loc.id}
              transform={`translate(${cx}, ${cy})`}
              onClick={() => onSelect?.(loc)}
              className={onSelect ? 'cursor-pointer' : ''}
            >
              {(isOnline || isSelected) && (
                <>
                  <circle r="22" fill="url(#nodeBeacon)" />
                  <circle
                    r="13"
                    fill="none"
                    stroke="#00ff88"
                    strokeWidth="1.4"
                    strokeOpacity="0.65"
                  />
                </>
              )}
              <circle
                r={isSelected ? 6.5 : 5}
                fill={dotColor}
                stroke="#030705"
                strokeWidth="2"
              />
              <g transform={`translate(${labelOffset.x}, ${labelOffset.y})`}>
                <rect
                  x="0"
                  y="0"
                  width={labelWidth}
                  height="20"
                  rx="6"
                  fill="#040b08"
                  fillOpacity="0.95"
                  stroke={isSelected || isOnline ? '#00ff88' : '#1f3b2e'}
                  strokeOpacity={isSelected || isOnline ? 0.9 : 0.7}
                  strokeWidth="1"
                />
                <text
                  x="9"
                  y="13.5"
                  fill={isSelected || isOnline ? '#00ff88' : '#e4e4e7'}
                  fontSize="10"
                  fontWeight={isSelected || isOnline ? '700' : '500'}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {labelText}
                </text>
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
