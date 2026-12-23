import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react'
import { parseAmount } from '../../lib/finance'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: number; onChange: (n: number) => void; digits?: number }

/** Campo de número no jeito brasileiro ("12,50"). Guarda o texto enquanto a pessoa digita e só avisa quando é um número. */
export default function NumInput({ value, onChange, digits = 2, ...rest }: Props) {
  // dinheiro sempre com os centavos ("26,90"); quantidade só com as casas que tiver ("1,35")
  const show = (n: number) => (n ? (digits === 2 ? n.toFixed(2) : String(Number(n.toFixed(digits)))).replace('.', ',') : '')
  const [text, setText] = useState(() => show(value))
  const last = useRef(value)
  useEffect(() => { if (value !== last.current) { last.current = value; setText(show(value)) } }) // eslint-disable-line react-hooks/exhaustive-deps
  return <input inputMode="decimal" placeholder="0,00" {...rest} value={text}
    onChange={e => { setText(e.target.value); const v = Math.abs(parseAmount(e.target.value || '0')); if (Number.isFinite(v)) { last.current = v; onChange(v) } }}
    onBlur={() => setText(show(last.current))}/>
}
