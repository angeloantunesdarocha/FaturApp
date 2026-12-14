"use client";
import { useEffect, useState, type ReactNode } from "react";
import styles from "./support.module.css";

const menu = [
  ["Início", "inicio", "M3 10 12 3l9 7v11h-6v-7H9v7H3Z"],
  ["Análise", "analise", "M3 20h18M5 16v-5m7 5V4m7 12V8"],
  ["Lançar", "lancar", "M12 3v18M3 12h18"],
  ["Corrida", "corrida", "M5 3h14v18H5ZM8 7h8M9 12h.1m6 0h.1M9 16h.1m6 0h.1"],
  ["Veículo", "veiculo", "M3 17v-6l3-6h12l3 6v6ZM3 11h18M6 17v3m12-3v3M7 14h1m8 0h1"],
];
export default function SupportShell({owner,children}:{owner:string;children:ReactNode}) {
  const [dark,setDark] = useState(false);
  useEffect(()=>{
    try {
      const stored = localStorage.getItem("fatur.account."+owner+".dark");
      setDark(stored === null ? matchMedia("(prefers-color-scheme:dark)").matches : stored === "true");
    } catch {}
  },[owner]);
  return <div className={styles.shell} data-dark={dark}>
    <div className="mx-auto mb-5 flex max-w-4xl items-center justify-between">
      <a href="/painel/index.html" className="text-2xl font-black tracking-tight">Fatur<span className={styles.brand}>App</span></a>
      <a href="/painel/index.html#conta" className="rounded-xl border px-4 py-3 text-sm font-bold">← Minha conta</a>
    </div>
    {children}
    <nav aria-label="Menu" className={styles.menu}>
      {menu.map(([name,hash,path])=><a key={hash} href={"/painel/index.html#"+hash}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>
        {name}
      </a>)}
    </nav>
  </div>
}
