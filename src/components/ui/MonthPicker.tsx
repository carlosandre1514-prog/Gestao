import { useEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { currentMonthLocal, monthLabel, monthShort } from '../../lib/finance'
import { useBack } from '../../lib/backStack'

const pad = (n: number) => String(n).padStart(2, '0')

/** Escolha de mês em português, igual em todos os navegadores (o campo nativo vira texto livre em alguns deles). */
export default function MonthPicker({ value, onChange }: { value: string; onChange: (ym: string) => void }) {
  const [open, setOpen] = useState(false)
  const [year, setYear] = useState(Number(value.slice(0, 4)))
  const box = useRef<HTMLDivElement>(null)
  const now = currentMonthLocal()
  useBack(open, () => setOpen(false))
  useEffect(() => { if (open) setYear(Number(value.slice(0, 4))) }, [open, value])
  useEffect(() => {
    if (!open) return
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', key) }
  }, [open])
  const pick = (ym: string) => { onChange(ym); setOpen(false) }

  return <div className="month-picker" ref={box}>
    <button type="button" className="month-button" onClick={() => setOpen(v => !v)} aria-label={`${monthLabel(value)}. Escolher outro mês`} aria-haspopup="dialog" aria-expanded={open}><CalendarDays size={15}/><span className="long">{monthLabel(value)}</span><span className="short" aria-hidden="true">{monthShort(Number(value.slice(0, 4)), Number(value.slice(5)) - 1)} {value.slice(0, 4)}</span></button>
    {open && <div className="month-pop glass" role="dialog" aria-label="Escolher mês">
      <div className="month-year"><button type="button" className="icon-button" onClick={() => setYear(y => y - 1)} aria-label="Ano anterior"><ChevronLeft size={16}/></button><strong>{year}</strong><button type="button" className="icon-button" onClick={() => setYear(y => y + 1)} aria-label="Próximo ano"><ChevronRight size={16}/></button></div>
      <div className="month-grid">{Array.from({ length: 12 }, (_, i) => { const ym = `${year}-${pad(i + 1)}`; return <button type="button" key={ym} className={`${ym === value ? 'on' : ''} ${ym === now ? 'now' : ''}`} aria-pressed={ym === value} aria-label={`${monthShort(year, i)} ${year}`} onClick={() => pick(ym)}>{monthShort(year, i)}</button> })}</div>
      {value !== now && <button type="button" className="text-button" onClick={() => pick(now)}>Voltar para este mês</button>}
    </div>}
  </div>
}
