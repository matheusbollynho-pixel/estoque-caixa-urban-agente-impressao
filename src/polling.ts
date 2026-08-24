import { createClient } from "@supabase/supabase-js"
import { lerConfig, configCompleta, type ConfigAgente } from "./config"
import { montarRecibo, type VendaParaImprimir } from "./escpos"
import { enviarParaImpressora } from "./impressora"
import { enviarParaImpressoraUsb } from "./impressoraUsb"

// Mesma URL/chave pública (anon) já usada no app web do Estoque & Caixa — não
// é segredo, é a mesma credencial que já vai embutida no bundle do site.
const SUPABASE_URL = "https://ixwmyhfmmtyjlnnwybsh.supabase.co"
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml4d215aGZtbXR5amxubnd5YnNoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc1NDQ1MDYsImV4cCI6MjEwMzEyMDUwNn0.ToIaCRaDoiUU9DAq9vOBiVSZeq4BeaOlrXPEuyKRcZg"

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

export type StatusAgente = "ocioso" | "imprimindo" | "erro" | "sem-config"

interface Callbacks {
  onStatus?: (status: StatusAgente, detalhe?: string) => void
}

const INTERVALO_MS = 5000

let rodando = false

export function iniciarPolling(callbacks: Callbacks = {}): void {
  if (rodando) return
  rodando = true
  loop(callbacks)
}

export function pararPolling(): void {
  rodando = false
}

async function loop(callbacks: Callbacks): Promise<void> {
  while (rodando) {
    await processarUmaRodada(callbacks)
    await esperar(INTERVALO_MS)
  }
}

function esperar(ms: number): Promise<void> {
  return new Promise((resolver) => setTimeout(resolver, ms))
}

// Melhor esforço, igual o heartbeat — reportar a falha não pode gerar uma
// segunda falha que trave o agente.
function registrarErroServidor(token: string, mensagem: string): void {
  supabase.rpc("registrar_erro_impressao", { p_token: token, p_mensagem: mensagem }).then(
    () => {},
    () => {},
  )
}

async function enviarRecibo(config: ConfigAgente, recibo: Buffer): Promise<void> {
  if (config.tipoConexao === "usb") {
    await enviarParaImpressoraUsb(recibo, config.nomeCompartilhamento)
    return
  }
  await enviarParaImpressora(config.impressoraHost, config.impressoraPorta, recibo)
}

async function processarUmaRodada(callbacks: Callbacks): Promise<void> {
  const config = lerConfig()
  if (!configCompleta(config)) {
    callbacks.onStatus?.("sem-config")
    return
  }

  // Melhor esforço — se o heartbeat falhar (ex: sem internet momentânea),
  // não deve travar a rodada de impressão em si.
  supabase.rpc("registrar_heartbeat_agente", { p_token: config.token }).then(
    () => {},
    () => {},
  )

  const { data, error } = await supabase.rpc("vendas_pendentes_impressao", { p_token: config.token })

  if (error) {
    callbacks.onStatus?.("erro", error.message)
    return
  }

  const vendas = (data ?? []) as VendaParaImprimir[]
  if (vendas.length === 0) {
    callbacks.onStatus?.("ocioso")
    return
  }

  // Nome/endereço/telefone vêm da cópia local (config.json) — não busca no
  // servidor a cada rodada pra não gerar tráfego à toa. Se o dono mudar esses
  // dados no painel web, precisa clicar em "Sincronizar" na janela do agente
  // (ver ipc "sincronizar-dados-loja" em main.ts).
  const dadosLoja = {
    nomeLoja: config.nomeLoja,
    enderecoLoja: config.enderecoLoja,
    telefoneLoja: config.telefoneLoja,
  }

  // Imprime uma de cada vez, em ordem — se uma falhar, para a rodada (não
  // pula pra próxima) pra não embaralhar a ordem de chegada na próxima
  // tentativa. Só marca como impressa DEPOIS que o envio pra impressora
  // terminou sem erro — se o agente cair no meio, a venda continua
  // pendente e é reimpressa na próxima rodada, em vez de sumir.
  for (const venda of vendas) {
    try {
      callbacks.onStatus?.("imprimindo")
      const recibo = montarRecibo(
        {
          nome: dadosLoja.nomeLoja,
          endereco: dadosLoja.enderecoLoja || null,
          telefone: dadosLoja.telefoneLoja || null,
        },
        venda,
      )
      await enviarRecibo(config, recibo)

      const { error: erroMarcar } = await supabase.rpc("marcar_venda_impressa", {
        p_venda_id: venda.venda_id,
        p_token: config.token,
      })
      if (erroMarcar) {
        const mensagem = `Impresso mas não confirmado: ${erroMarcar.message}`
        callbacks.onStatus?.("erro", mensagem)
        registrarErroServidor(config.token, mensagem)
        return
      }
    } catch (erro) {
      const mensagem = erro instanceof Error ? erro.message : "Falha ao imprimir"
      callbacks.onStatus?.("erro", mensagem)
      registrarErroServidor(config.token, mensagem)
      return
    }
  }

  callbacks.onStatus?.("ocioso")
}

const VENDA_TESTE: Omit<VendaParaImprimir, "criado_em"> = {
  venda_id: "00000000-0000-0000-0000-000000000000",
  numero: 0,
  vendedor_nome: "Vendedor(a) Teste",
  cliente_nome: "Cliente Teste",
  forma_pagamento: "dinheiro",
  fiado: false,
  subtotal: 84.8,
  desconto_tipo: "valor",
  desconto_valor: 5,
  valor_total: 79.8,
  itens: [
    { nome: "Camiseta Basica", tamanho: "M", cor: "Azul", quantidade: 1, preco_unitario: 49.9 },
    { nome: "Meia Cano Alto", tamanho: "Unico", cor: "Preta", quantidade: 2, preco_unitario: 14.95 },
  ],
}

export async function imprimirTeste(config: ConfigAgente): Promise<void> {
  const recibo = montarRecibo(
    {
      nome: config.nomeLoja || "Impressão de teste",
      endereco: config.enderecoLoja || null,
      telefone: config.telefoneLoja || null,
    },
    { ...VENDA_TESTE, criado_em: new Date().toISOString() },
  )
  await enviarRecibo(config, recibo)
}

export interface DadosLojaToken {
  nomeLoja: string
  enderecoLoja: string
  telefoneLoja: string
}

// Busca nome/endereço/telefone da loja direto do banco a partir do token —
// evita depender de digitação manual (e erro de digitação) a cada instalação
// nova, já que o token sozinho já identifica a loja.
export async function buscarDadosLoja(token: string): Promise<DadosLojaToken | null> {
  if (!token) return null
  const { data, error } = await supabase.rpc("dados_loja_por_token", { p_token: token })
  if (error || !data || data.length === 0) return null
  const linha = data[0]
  return {
    nomeLoja: linha.nome_loja ?? "",
    enderecoLoja: linha.endereco ?? "",
    telefoneLoja: linha.telefone ?? "",
  }
}
