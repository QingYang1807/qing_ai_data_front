const paths = {
  user: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4.5 21v-1a5 5 0 0 1 5-5h5a5 5 0 0 1 5 5v1",
  lock: "M7 10V8a5 5 0 1 1 10 0v2M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM12 14.5v2",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  hidden: "M3 3l18 18M10 5.2a10 10 0 0 1 2-.2c6.5 0 10 7 10 7a19 19 0 0 1-3 4M6 7A20 20 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5-1.3M10 10a3 3 0 0 0 4 4",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  back: "M20 12H4m6-6-6 6 6 6",
  collect: "M12 3v12m-5-5 5 5 5-5M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
  library: "M4 4v16m5-16v16m5-15 6 15",
  graph: "M15 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM8 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm14 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM6.5 15.3l4-7.6m3 0 4 7.6M8 18h8",
  tasks: "M10 6h11M10 12h11M10 18h11M3 5l1.5 1.5L7 3.7M3 11l1.5 1.5L7 9.7M3 17l1.5 1.5L7 15.7",
  search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Zm-2 5.5 5 5",
  logout: "M11 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6m5-13 5 5-5 5m-6-5h11",
  link: "M9.3 14.7l5.4-5.4m-3.1-2.5 2.1-2.1a4.67 4.67 0 1 1 6.6 6.6l-3.5 3.5a4.67 4.67 0 0 1-6.6 0m2.2 2.4-2.1 2.1a4.67 4.67 0 1 1-6.6-6.6l3.5-3.5a4.67 4.67 0 0 1 6.6 0",
  paste: "M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M10 3h4a2 2 0 0 1 0 4h-4a2 2 0 0 1 0-4ZM9 12h6m-6 4h4",
  upload: "M12 16V3m-5 5 5-5 5 5M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
  video: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM10 9l5 3-5 3Z",
  audio: "M3 10v4M7 6v12M12 3v18M17 6v12M21 10v4",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 6.8V12l3.5 2",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  list: "M3 5h3v3H3zM10 6.5h11M3 15h3v3H3zM10 16.5h11",
  star: "M12 2.5l3 6.1 6.8 1-4.9 4.8 1.1 6.7-6-3.2-6 3.2 1.1-6.7-4.9-4.8 6.8-1Z",
  plus: "M12 4v16M4 12h16",
}

export function Icon({name,size=18}:{name:keyof typeof paths;size?:number}) {
  return <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" width={size} height={size}
    fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]}/>
  </svg>
}
