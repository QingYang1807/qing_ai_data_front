import { ArrowDown, Database, KeyRound, Shield } from 'lucide-react';

/** Inline vector marks, independent of product labels and credential state. */
export function ProviderIcon({ name, size = 36 }: { name: string; size?: number }) {
  const id = name.toLowerCase();
  const attrs = { width: size, height: size, viewBox: '0 0 40 40', 'aria-hidden': true } as const;
  if (/deepseek|深度求索/.test(id))
    return (
      <svg {...attrs}>
        <path
          fill="#1048ff"
          d="M36 12q3-1 3-5-3 1-5-1-2-3-5-2 1 4 4 6-5 4-10 0-12-7-20 2Q-2 20 4 29q5 8 14 8-7-2-9-8-3-7 2-8 3 0 7 6l8 6q-8-1-13-6 4 8 14 8 2 0 4-2 3 2 6-1l-4-3q5-7 3-13z"
        />
        <path d="M17 13q8 0 12 9-6-3-12-9" fill="white" />
        <circle cx="29" cy="22" r="1.3" fill="white" />
      </svg>
    );
  if (/tavily|^extract$/.test(id))
    return (
      <svg {...attrs}>
        {['#ff466d', '#25b28b', '#ff9735', '#497de9', '#7c69f3'].map((fill, i) => (
          <path
            key={fill}
            fill={fill}
            transform={'rotate(' + i * 72 + ' 20 20)'}
            d="M20 19C26 13 28 9 25 5C22 0 15 1 15 6C15 10 20 13 20 19Z"
          />
        ))}
      </svg>
    );
  if (/iqs|cleversee|ali_fetch|阿里/.test(id))
    return (
      <svg {...attrs}>
        <path
          fill="#ff6e00"
          d="M5 6H16L11 11H8Q6 11 6 13V26Q6 29 9 29H11L16 34H6Q0 34 0 28V12Q0 6 5 6M35 6H24L29 11H32Q34 11 34 13V26Q34 29 31 29H29L24 34H34Q40 34 40 28V12Q40 6 35 6M12 18H28V22H12Z"
        />
      </svg>
    );
  if (/bocha|博查/.test(id))
    return (
      <svg {...attrs}>
        <circle cx="8" cy="5" r="4" fill="#6c87ff" />
        <path fill="#1643ff" d="M4 13q0-4 5-4t5 4v4a12 12 0 1 1-10 9zm14 10a4 4 0 1 0 5 7 4 4 0 1 0-5-7" />
      </svg>
    );
  if (id.includes('brave'))
    return (
      <svg {...attrs}>
        <path fill="#ff4905" d="M5 11 8 4l6 1 6-3 6 3 6-1 3 7 4 3-4 15-15 10L5 29 1 14z" />
        <path
          stroke="white"
          strokeWidth="2.5"
          strokeLinejoin="round"
          fill="none"
          d="m11 27-4-12 5-5 8 2 8-2 5 5-4 12-9 6zm0-12 6 3-1 7 4 3 4-3-1-7 6-3m-13 9h8"
        />
      </svg>
    );
  if (/duckduckgo|serpapi/.test(id))
    return (
      <svg {...attrs}>
        <circle cx="20" cy="20" r="19" fill="#ed5932" />
        <path fill="white" d="M18 37q-1-9-7-16Q5 10 16 8q8 0 8 9l-2 6 5 13" />
        <circle cx="18" cy="15" r="1.7" fill="#142133" />
        <path fill="#ffc027" d="M15 20q3 2 15-3 6 1-1 4l-8 2q3 3 9 1-6 6-15-4" />
        <path fill="#01a652" d="m17 28 10 3-1-5-9 7z" />
      </svg>
    );
  if (/douyin|抖音/.test(id))
    return (
      <svg {...attrs}>
        <rect width="38" height="38" x="1" y="1" rx="10" fill="#08090b" />
        {['#1ff7fa', '#ff0946', '#fff'].map((c, i) => (
          <path
            key={c}
            transform={'translate(' + [-1.4, 1.4, 0][i] + ',0)'}
            stroke={c}
            strokeWidth="4.5"
            fill="none"
            d="M31 15q-8 0-9-8v17a6.6 6.6 0 1 1-5-6"
          />
        ))}
      </svg>
    );
  if (/zhihu|知乎|qcc|企查查/.test(id))
    return (
      <svg {...attrs}>
        <rect x="2" y="2" width="36" height="36" rx="8" fill="#066cff" />
        <text x="20" y="29" fill="white" textAnchor="middle" fontSize="26" fontWeight="600">
          {/zhihu|知乎/.test(id) ? '知' : '查'}
        </text>
      </svg>
    );
  return (
    <svg {...attrs}>
      <rect x="1" y="1" width="38" height="38" rx="10" fill="#e9f0ff" />
      <text x="20" y="28" fill="#1744ff" textAnchor="middle" fontWeight="700" fontSize="23">
        {name.slice(0, 1).toUpperCase()}
      </text>
    </svg>
  );
}

export function CapabilityIcon({ code }: { code: string }) {
  if (code.startsWith('search.use.')) return <ProviderIcon name={code.slice(11)} size={39} />;
  if (code.includes('dataset')) return <Database color="#1042ff" size={36} strokeWidth={2.2} />;
  if (code.includes('export'))
    return (
      <span className="iam-download">
        <ArrowDown size={25} />
      </span>
    );
  if (code.includes('credentials')) return <KeyRound color="#50586a" size={35} strokeWidth={2.4} />;
  return <Shield color="#1643f5" size={34} />;
}
