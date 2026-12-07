import React from 'react';
import type { ServerLocation } from '../types/vpn';

interface WorldMapProps {
  locations: ServerLocation[];
  selectedId?: string | null;
  onSelect?: (location: ServerLocation) => void;
}

/**
 * Stylized vector cybersecurity world map showing planned WireGuard exit hubs.
 * Uses explicit 'planned' markers so regions are never misrepresented as online.
 */
export const WorldMap: React.FC<WorldMapProps> = ({ locations, selectedId, onSelect }) => {
  return (
    <div className="relative w-full overflow-hidden rounded-2xl border border-emerald-500/20 bg-[#060d0a] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
        <span className="font-mono uppercase tracking-wider text-emerald-400">
          Global WireGuard Topology Map
        </span>
        <div className="flex items-center gap-4 font-mono">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Planned Launch Node (Not Deployed)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#00ff88]" />
            Selected Region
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
          <pattern id="mapGrid" width="32" height="32" patternUnits="userSpaceOnUse">
            <path d="M 32 0 L 0 0 0 32" fill="none" stroke="rgba(16,185,129,0.08)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="1000" height="460" fill="url(#mapGrid)" rx="12" />

        {/* Stylized Continent Silhouettes */}
        <g fill="#0e2219" stroke="#1b4332" strokeWidth="1.2">
          {/* North America */}
          <path d="M120,85 L265,70 L320,125 L290,210 L235,235 L185,205 L135,155 Z" />
          {/* South America */}
          <path d="M250,245 L325,260 L350,335 L295,415 L255,375 L240,295 Z" />
          {/* Europe & UK */}
          <path d="M445,105 L560,95 L575,165 L525,185 L465,175 L440,145 Z" />
          {/* Africa */}
          <path d="M455,195 L560,190 L595,265 L545,375 L485,355 L455,260 Z" />
          {/* Asia + India + SE Asia */}
          <path d="M575,90 L820,85 L865,175 L805,265 L750,305 L695,275 L645,230 L585,180 Z" />
          {/* Australia */}
          <path d="M765,325 L860,320 L880,390 L790,405 L755,365 Z" />
        </g>

        {/* Planned Node Links (subtle dashed topology lines) */}
        <g stroke="#00ff88" strokeOpacity="0.16" strokeDasharray="4 4" strokeWidth="1.2">
          <line x1="280" y1="185" x2="482" y2="150" />
          <line x1="482" y1="150" x2="520" y2="162" />
          <line x1="520" y1="162" x2="695" y2="255" />
          <line x1="695" y1="255" x2="760" y2="300" />
        </g>

        {/* Server Nodes */}
        {locations.map((loc) => {
          const isSelected = selectedId === loc.id;
          const labelWidth = loc.country.length * 7 + 40;
          // Offset UK label above-left and DE slightly below-right so European nodes never collide
          const labelOffset =
            loc.countryCode === 'GB'
              ? { x: -(labelWidth + 10), y: -22 }
              : loc.countryCode === 'DE'
                ? { x: 10, y: 2 }
                : { x: 10, y: -10 };

          return (
            <g
              key={loc.id}
              transform={`translate(${loc.mapX}, ${loc.mapY})`}
              onClick={() => onSelect?.(loc)}
              className={onSelect ? 'cursor-pointer' : ''}
            >
              {isSelected && (
                <circle r="18" fill="none" stroke="#00ff88" strokeWidth="1.5" strokeOpacity="0.55" />
              )}
              <circle
                r={isSelected ? 7 : 5.5}
                fill={isSelected ? '#00ff88' : '#fbbf24'}
                stroke="#040706"
                strokeWidth="2"
              />
              <g transform={`translate(${labelOffset.x}, ${labelOffset.y})`}>
                <rect
                  x="0"
                  y="0"
                  width={labelWidth}
                  height="20"
                  rx="5"
                  fill="#050b08"
                  fillOpacity="0.94"
                  stroke={isSelected ? '#00ff88' : '#1f3b2e'}
                  strokeWidth="1"
                />
                <text
                  x="8"
                  y="13.5"
                  fill={isSelected ? '#00ff88' : '#e4e4e7'}
                  fontSize="10.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {loc.countryCode} · {loc.country}
                </text>
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
