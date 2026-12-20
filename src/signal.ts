export function signal(state: 'ready' | 'missing' | 'changed' | 'verified' | 'approved'): string {
  const broken = state === 'missing' || state === 'changed'
  const done = state === 'verified' || state === 'approved'
  const accent = broken ? '#ff927b' : '#c2fb57'
  const grid = Array.from({ length: 19 }, (_, i) => 'M' + (16 + i * 16) + ' 2v112').join('')
    + Array.from({ length: 7 }, (_, i) => 'M0 ' + (10 + i * 16) + 'h320').join('')
  const slots = [33, 48, 63].map(y => `
    <g transform="translate(25 ${y})">
      <rect width="43" height="12" rx="2" fill="#102f29"/>
      <path d="M5 5h17m-17 3h11" stroke="#92b69c"/>
      <circle cx="37" cy="6" r="2" fill="#c2fb57" stroke="none"/>
    </g>`).join('')
  return `<svg viewBox="0 0 320 116" width="100%" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg"
    fill="none" stroke="#102f29" stroke-linejoin="round" stroke-linecap="round">
    <path d="${grid}" stroke="#90bba1" opacity=".14" stroke-width=".7"/>
    <path d="M12 10h8m-4-4v8m284-4h8m-4-4v8M12 106h8m-4-4v8m284-4h8m-4-4v8" stroke="#84a893"/>
    <g stroke-width="1.6">
      <path d="M20 29l12-10h54v65L74 94H20Z" fill="#85aa93"/>
      <path d="M20 29l12-10h54L74 29Z" fill="#d4decb"/>
      <rect x="20" y="29" width="54" height="65" rx="3" fill="#f5f4eb"/>
      ${slots}
      <path d="M26 81v6m4-6v6m4-6v6m4-6v6m4-6v6m4-6v6m4-6v6"/>
      <circle cx="64" cy="84" r="3" fill="#c2fb57"/>
      <path d="M216 89V37q0-5 5-5h23l8 8h38q5 0 5 5v44Z" fill="#82a990"/>
      <g transform="rotate(-6 255 59)">
        <path d="M229 78V26h46l11 11v41Z" fill="#f5f4eb"/>
        <path d="M275 26v11h11M237 37h22m-22 5h31" stroke="#6f9280"/>
      </g>
      <path d="M216 88l7-34q1-5 6-5h72q5 0 4 5l-8 35q-1 5-6 5h-70q-6 0-5-6Z" fill="${done ? accent : '#d6e3bc'}"/>
      <path d="M249 65h23l-2 8h-23Z" fill="#f5f4eb"/>
      <path d="M253 69h13"/>
    </g>
    <g stroke="${accent}" stroke-width="2.6">
      <path d="${broken ? 'M94 60h42m48 0h23' : 'M94 60H207'}" stroke-dasharray="1 6" opacity="${broken ? '.65' : '1'}"/>
      <path d="M201 54l6 6-6 6"/>
    </g>
    ${broken ? `<path d="M157 44q3-5 6 0l16 28q2 4-3 4h-32q-5 0-3-4Z" fill="${accent}"/>
      <path d="M160 53v10m0 6v.2" stroke-width="3.5"/>`
      : done ? `<circle cx="160" cy="60" r="17" fill="${accent}"/>
      <path d="M152 60l6 6 11-13" stroke-width="3.5"/>`
      : `<path d="M149 46h15l8 8v20h-23Z" fill="#c2fb57" stroke-width="2"/>
      <path d="M164 46v8h8m-18 6h12m-12 5h8" stroke-width="1.6"/>`}
  </svg>`
}
