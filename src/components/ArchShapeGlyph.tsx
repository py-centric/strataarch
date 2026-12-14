import React from 'react';
import { NodeCategory } from '../types/architecture';

interface ArchShapeGlyphProps {
  category: NodeCategory;
  color: string;
  size?: number;
}

/**
 * Distinct domain-native architectural vector symbols (Database cylinder, Compute cluster,
 * Ingress gateway router, Event queue bus, Storage volume, Telemetry radar, Security shield).
 */
export const ArchShapeGlyph: React.FC<ArchShapeGlyphProps> = ({
  category,
  color,
  size = 24,
}) => {
  switch (category) {
    case 'database':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <ellipse cx="12" cy="5.5" rx="7.5" ry="3" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="1.7" />
          <path d="M4.5 5.5v13c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-13" stroke={color} strokeWidth="1.7" />
          <path d="M4.5 12c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3" stroke={color} strokeWidth="1.5" strokeOpacity="0.75" />
        </svg>
      );

    case 'ingress':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <circle cx="12" cy="12" r="8.5" fill={color} fillOpacity="0.16" stroke={color} strokeWidth="1.7" />
          <path d="M4 12h6m4 0h6M12 4v6m0 4v6" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="12" cy="12" r="2.6" fill={color} />
          <path d="M17.5 9.5L20 12l-2.5 2.5" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'messaging':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect x="3" y="5" width="18" height="14" rx="3" fill={color} fillOpacity="0.16" stroke={color} strokeWidth="1.7" />
          <path d="M7 9h6M7 12h10M7 15h8" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
          <path d="M15 9l2.5 3L15 15" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'storage':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <path
            d="M4.5 7.5L12 3.5l7.5 4v9L12 20.5l-7.5-4v-9z"
            fill={color}
            fillOpacity="0.16"
            stroke={color}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path d="M4.5 7.5L12 11.5l7.5-4M12 11.5v9" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      );

    case 'observability':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect x="3" y="4" width="18" height="16" rx="3" fill={color} fillOpacity="0.15" stroke={color} strokeWidth="1.7" />
          <path
            d="M5.5 13.5h3l2-5 3 8.5 2-4.5h3"
            stroke={color}
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'security':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <path
            d="M12 3.5l7 3v5.2c0 4.4-3 7.7-7 8.8-4-1.1-7-4.4-7-8.8V6.5l7-3z"
            fill={color}
            fillOpacity="0.18"
            stroke={color}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path d="M9.2 12.2l2 2 3.8-4" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'compute':
    default:
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect x="6" y="6" width="12" height="12" rx="2.5" fill={color} fillOpacity="0.2" stroke={color} strokeWidth="1.7" />
          <rect x="9.5" y="9.5" width="5" height="5" rx="1" fill={color} />
          <path
            d="M9 3.5v2.5M15 3.5v2.5M9 18v2.5M15 18v2.5M3.5 9H6M3.5 15H6M18 9h2.5M18 15h2.5"
            stroke={color}
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );
  }
};
