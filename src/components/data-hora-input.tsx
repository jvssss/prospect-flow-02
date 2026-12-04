import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * Campo de data e hora para digitar ("dd/mm/aaaa hh:mm"), no lugar do seletor
 * do navegador. Só os números são digitados; barras, espaço e dois-pontos
 * entram sozinhos.
 *
 * O valor de fora continua no formato do <input type="datetime-local">
 * ("aaaa-mm-ddThh:mm"), então quem usa o campo não muda nada. Enquanto a data
 * está incompleta ou é inválida, o valor de fora fica vazio.
 * Sem hora digitada, vale 09:00.
 */

const HORA_PADRAO = "09:00";

function mascarar(digitos: string): string {
  const d = digitos.slice(0, 12);
  let s = d.slice(0, 2);
  if (d.length > 2) s += "/" + d.slice(2, 4);
  if (d.length > 4) s += "/" + d.slice(4, 8);
  if (d.length > 8) s += " " + d.slice(8, 10);
  if (d.length > 10) s += ":" + d.slice(10, 12);
  return s;
}

/** "dd/mm/aaaa[ hh:mm]" mascarado -> "aaaa-mm-ddThh:mm", ou "" se incompleto/inválido. */
function paraValor(texto: string): string {
  const d = texto.replace(/\D/g, "");
  if (d.length !== 8 && d.length !== 12) return "";
  const dia = Number(d.slice(0, 2));
  const mes = Number(d.slice(2, 4));
  const ano = Number(d.slice(4, 8));
  const hora = d.length === 12 ? d.slice(8, 10) : HORA_PADRAO.slice(0, 2);
  const min = d.length === 12 ? d.slice(10, 12) : HORA_PADRAO.slice(3, 5);
  if (Number(hora) > 23 || Number(min) > 59) return "";
  const dt = new Date(ano, mes - 1, dia);
  // Recusa 31/02, 32/01 etc.: o Date "conserta" sozinho e muda o dia/mês.
  if (dt.getFullYear() !== ano || dt.getMonth() !== mes - 1 || dt.getDate() !== dia) return "";
  return `${d.slice(4, 8)}-${d.slice(2, 4)}-${d.slice(0, 2)}T${hora}:${min}`;
}

/** "aaaa-mm-ddThh:mm" -> "dd/mm/aaaa hh:mm". */
function paraTexto(valor: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(valor ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : "";
}

export function DataHoraInput({
  value,
  onChange,
  className,
  placeholder = "dd/mm/aaaa hh:mm",
}: {
  value: string;
  onChange: (valor: string) => void;
  className?: string;
  placeholder?: string;
}) {
  const [texto, setTexto] = useState(() => paraTexto(value));

  // Valor trocado por fora (outro lead, campo limpo depois do desfecho):
  // reescreve o texto, mas não atropela o que está sendo digitado.
  useEffect(() => {
    if (paraValor(texto) !== value) setTexto(paraTexto(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const completo = texto.replace(/\D/g, "").length >= 8;
  const invalido = completo && !paraValor(texto);

  return (
    <Input
      inputMode="numeric"
      autoComplete="off"
      placeholder={placeholder}
      value={texto}
      aria-invalid={invalido || undefined}
      title={invalido ? "Data ou hora inválida" : "Sem hora, fica 09:00"}
      className={cn(invalido && "border-destructive focus-visible:ring-destructive", className)}
      onChange={(e) => {
        const t = mascarar(e.target.value.replace(/\D/g, ""));
        setTexto(t);
        onChange(paraValor(t));
      }}
    />
  );
}
