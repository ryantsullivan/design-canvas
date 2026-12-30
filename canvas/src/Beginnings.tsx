// What a design and a board look like, drawn for the home page of a project that has none yet.
export function Beginnings() {
  return (
    <svg
      className="dz-beginnings"
      viewBox="0 0 264 148"
      width="264"
      height="148"
      aria-hidden="true"
    >
      {/* A board, behind: two notes with an arrow between them, and a third. */}
      <g transform="rotate(4 196 68)">
        <rect className="paper" x="128" y="12" width="124" height="98" rx="8" />
        <rect className="note-a" x="174" y="26" width="30" height="30" rx="3" />
        <rect className="note-b" x="212" y="64" width="30" height="30" rx="3" />
        <rect className="note-c" x="174" y="68" width="30" height="30" rx="3" />
        <path className="line" d="M210 41h17v15m-4-4 4 4 4-4" />
        <path className="ink" d="M180 35h16m-16 7h10M218 73h16m-16 7h12M180 77h14m-14 7h16" />
      </g>
      {/* A design, in front: a screen with a picture, words and a button. */}
      <g transform="rotate(-3 82 82)">
        <rect className="paper" x="16" y="30" width="136" height="104" rx="8" />
        <path className="edge" d="M16 48h136" />
        <circle className="dot" cx="26" cy="39" r="2.5" />
        <circle className="dot" cx="35" cy="39" r="2.5" />
        <circle className="dot" cx="44" cy="39" r="2.5" />
        <rect className="picture" x="92" y="60" width="48" height="60" rx="5" />
        <path className="line" d="m96 112 12-15 9 10 7-8 12 13" />
        <circle className="sun" cx="127" cy="74" r="5" />
        <rect className="title" x="28" y="62" width="50" height="8" rx="4" />
        <path className="ink" d="M30 81h46m-46 8h36" />
        <rect className="button" x="28" y="102" width="34" height="14" rx="4" />
      </g>
    </svg>
  );
}
