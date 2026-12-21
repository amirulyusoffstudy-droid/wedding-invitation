import { useEffect, useState } from "react";

const WEDDING_START = new Date("2026-12-26T11:00:00+08:00").getTime();

function remainingTime() {
  const total = Math.max(0, Math.floor((WEDDING_START - Date.now()) / 1000));
  return [Math.floor(total / 86400), Math.floor(total % 86400 / 3600), Math.floor(total % 3600 / 60), total % 60];
}

export function Countdown() {
  const [parts, setParts] = useState(remainingTime);
  useEffect(() => {
    let timer: number | undefined;
    const resume = () => {
      window.clearInterval(timer);
      if (document.hidden) return;
      setParts(remainingTime());
      if (Date.now() < WEDDING_START) timer = window.setInterval(() => setParts(remainingTime()), 1000);
    };
    resume();
    document.addEventListener("visibilitychange", resume);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", resume); };
  }, []);

  return <div className="countdown-panel" aria-label="Countdown menuju majlis">
    <p>Menuju Cinta Abadi</p>
    <div className="countdown-grid" aria-live="off">
      {parts.map((value, index) => <span key={index}>
        <strong>{index === 0 ? value : String(value).padStart(2, "0")}</strong>
        <small>{["hari", "jam", "minit", "saat"][index]}</small>
      </span>)}
    </div>
  </div>;
}
