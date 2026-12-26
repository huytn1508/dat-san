import { addDays, dayName, shortDate } from "@/lib/time";

export function DayStrip({ today, date, onPick }: { today: string; date: string; onPick: (date: string) => void }) {
  return (
    <div className="days" role="group" aria-label="Chọn ngày">
      {Array.from({ length: 14 }, (_, i) => addDays(today, i)).map((d) => (
        <button key={d} aria-pressed={d === date} onClick={() => onPick(d)}>
          <span>{dayName(d, today)}</span><b>{shortDate(d)}</b>
        </button>
      ))}
    </div>
  );
}
