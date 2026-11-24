import { useEffect, useId, useState } from 'react';
import { CFormInput, CFormSelect } from '@coreui/react-pro';
import { FORMATOS_PRONTOS, PREFIXO_PERSONALIZADO, aplicarFormato, lerPadrao } from '../../lib/formatos';

const PERSONALIZADO = '__personalizado';

/** Exemplo para mostrar como o padrão personalizado fica */
function exemplo(padrao: string, tipo?: string) {
  const f = `${PREFIXO_PERSONALIZADO}${padrao}`;
  const amostras = tipo === 'numero' ? [1234.5, '2026-11-23T18:30:00'] : tipo === 'data' ? ['2026-11-23T18:30:00', 1234.5] : ['2026-11-23T18:30:00', 1234.5, 202611];
  for (const a of amostras) {
    const r = aplicarFormato(a, f);
    if (r !== null) return r;
  }
  return null;
}

/**
 * Escolha do formato de uma coluna: "Padrão" (o do visual), as opções prontas em ordem
 * alfabética e, por último, "Personalizado…", que abre um campo para o padrão (ex.: MM/yyyy
 * ou FORMAT([anomes_referente], 'MM/yyyy')).
 */
export function SeletorFormato({
  valor,
  onChange,
  rotuloAria,
  tipo,
  disabled,
}: {
  valor: string | null | undefined;
  onChange: (v: string | null) => void;
  rotuloAria: string;
  /** Tipo da coluna, só para escolher o exemplo */
  tipo?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const personalizado = !!valor && valor.startsWith(PREFIXO_PERSONALIZADO);
  const [abrindo, setAbrindo] = useState(false);
  const [texto, setTexto] = useState(personalizado ? valor!.slice(PREFIXO_PERSONALIZADO.length) : '');
  useEffect(() => {
    if (personalizado) setTexto(valor!.slice(PREFIXO_PERSONALIZADO.length));
  }, [valor, personalizado]);
  const mostrarCampo = personalizado || abrindo;
  const padrao = lerPadrao(texto);
  const ex = padrao ? exemplo(padrao, tipo) : null;

  return (
    <div className="seletor-formato">
      <CFormSelect
        size="sm"
        aria-label={rotuloAria}
        disabled={disabled}
        value={mostrarCampo ? PERSONALIZADO : (valor ?? '')}
        onChange={(e) => {
          const v = e.target.value;
          if (v === PERSONALIZADO) {
            setAbrindo(true);
            if (padrao) onChange(`${PREFIXO_PERSONALIZADO}${padrao}`);
            return;
          }
          setAbrindo(false);
          onChange(v || null);
        }}
      >
        <option value="">Padrão</option>
        {FORMATOS_PRONTOS.map((f) => (
          <option key={f.id} value={f.id}>
            {f.nome}
          </option>
        ))}
        <option value={PERSONALIZADO}>Personalizado…</option>
      </CFormSelect>
      {mostrarCampo && !disabled && (
        <>
          <CFormInput
            size="sm"
            id={id}
            className="mt-1 font-monospace"
            aria-label={`${rotuloAria}: padrão personalizado`}
            placeholder="FORMAT([coluna], 'MM/yyyy') ou #,##0.00"
            maxLength={140}
            spellCheck={false}
            autoFocus={abrindo && !personalizado}
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              const p = lerPadrao(e.target.value);
              onChange(p ? `${PREFIXO_PERSONALIZADO}${p}` : null);
              if (!p) setAbrindo(true);
            }}
          />
          <div className="seletor-formato-ajuda">
            {padrao ? (ex !== null ? <>Exemplo: <strong>{ex}</strong></> : 'Padrão não reconhecido; o valor aparece como está.') : 'Datas: dd/MM/yyyy, MMM/yy · Números: #,##0.00, N2, C0, P1, 0000'}
          </div>
        </>
      )}
    </div>
  );
}
