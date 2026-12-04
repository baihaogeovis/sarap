type Name = "bench" | "tasks" | "map" | "brief" | "layers" | "admin" | "wave";

export function Icon({ name }: { name: Name }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (name === "wave") {
    return (
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
        <path d="M1.5 7.5c1.8 0 1.8-3 3.6-3s1.8 3 3.6 3 1.8-3 3.6-3 1.8 3 3.6 3 1.8-3 3.6-3" fill="none" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" />
        <path d="M1.5 13.2c1.8 0 1.8-3 3.6-3s1.8 3 3.6 3 1.8-3 3.6-3 1.8 3 3.6 3 1.8-3 3.6-3" fill="none" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    );
  }
  if (name === "bench") {
    return (
      <svg {...common}>
        <circle cx="8" cy="8" r="5.2" />
        <circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none" />
        <path d="M8 2.6V4.2M8 11.8V13.4M2.6 8H4.2M11.8 8H13.4" />
      </svg>
    );
  }
  if (name === "tasks") {
    return (
      <svg {...common}>
        <rect x="3" y="2.5" width="10" height="11" rx="1.5" />
        <path d="M5.5 6h5M5.5 8.5h5M5.5 11h3" />
      </svg>
    );
  }
  if (name === "map") {
    return (
      <svg {...common}>
        <path d="M2.5 4.2 6 3l4 1.4L13.5 3v8.8L10 13.2 6 11.8 2.5 13.2V4.2Z" />
        <path d="M6 3v8.8M10 4.4V13.2" />
      </svg>
    );
  }
  if (name === "brief") {
    return (
      <svg {...common}>
        <path d="M4 2.8h5.2L12.2 6v7.2H4V2.8Z" />
        <path d="M9 2.8V6h3.2M6 8.2h4M6 10.4h3" />
      </svg>
    );
  }
  if (name === "layers") {
    return (
      <svg {...common}>
        <path d="M8 2.4 13 5.2 8 8 3 5.2 8 2.4Z" />
        <path d="M3 8 8 10.8 13 8" />
        <path d="M3 10.6 8 13.4 13 10.6" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M8 1.8 9.1 6.2 13.6 6.2 10 8.9 11.2 13.4 8 10.6 4.8 13.4 6 8.9 2.4 6.2 6.9 6.2 8 1.8Z" />
    </svg>
  );
}
