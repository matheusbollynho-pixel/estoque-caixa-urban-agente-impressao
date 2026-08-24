const campoNome = document.getElementById("nome")
const campoEndereco = document.getElementById("endereco")
const campoTelefoneLoja = document.getElementById("telefoneLoja")
const campoToken = document.getElementById("token")
const campoHost = document.getElementById("host")
const campoPorta = document.getElementById("porta")
const campoImpressoraUsb = document.getElementById("impressoraUsb")
const botaoTipoRede = document.getElementById("tipoRede")
const botaoTipoUsb = document.getElementById("tipoUsb")
const secaoRede = document.getElementById("secaoRede")
const secaoUsb = document.getElementById("secaoUsb")
const botaoAtualizarImpressoras = document.getElementById("atualizarImpressoras")
const botaoSincronizar = document.getElementById("sincronizar")
const botaoSalvar = document.getElementById("salvar")
const botaoTestar = document.getElementById("testar")
const botaoDetectar = document.getElementById("detectar")
const resultadosDeteccao = document.getElementById("resultadosDeteccao")
const bolinha = document.getElementById("bolinha")
const statusTexto = document.getElementById("statusTexto")
const mensagem = document.getElementById("mensagem")

let tipoConexao = "rede"
let nomeCompartilhamentoAtual = ""

const corPorStatus = {
  ocioso: "#4caf7d",
  imprimindo: "#f0a93f",
  erro: "#e2555c",
  "sem-config": "#666",
}

const textoPorStatus = {
  ocioso: "Conectado — aguardando vendas",
  imprimindo: "Imprimindo...",
  erro: "Erro",
  "sem-config": "Sem configuração",
}

function mostrarStatus(info) {
  const status = info?.status ?? "sem-config"
  bolinha.style.background = corPorStatus[status] ?? "#666"
  statusTexto.textContent = textoPorStatus[status] ?? status
  if (status === "erro" && info?.detalhe) {
    statusTexto.textContent += `: ${info.detalhe}`
  }
}

function mostrarMensagem(texto, tipo) {
  mensagem.textContent = texto
  mensagem.className = tipo ?? ""
  if (tipo === "erro") return // fica na tela até a próxima ação — dá tempo de ler/copiar
  setTimeout(() => {
    mensagem.textContent = ""
    mensagem.className = ""
  }, 5000)
}

function selecionarTipoConexao(tipo) {
  tipoConexao = tipo
  botaoTipoRede.classList.toggle("ativo", tipo === "rede")
  botaoTipoUsb.classList.toggle("ativo", tipo === "usb")
  secaoRede.classList.toggle("visivel", tipo === "rede")
  secaoUsb.classList.toggle("visivel", tipo === "usb")
  if (tipo === "usb") carregarImpressorasWindows()
}

async function carregarImpressorasWindows() {
  const impressoraSelecionada = campoImpressoraUsb.value
  campoImpressoraUsb.innerHTML = "<option>Carregando...</option>"
  const nomes = await window.agenteEstoqueCaixa.listarImpressorasWindows()
  campoImpressoraUsb.innerHTML = ""
  if (nomes.length === 0) {
    campoImpressoraUsb.innerHTML = "<option value=''>Nenhuma impressora instalada encontrada</option>"
    return
  }
  for (const nome of nomes) {
    const opcao = document.createElement("option")
    opcao.value = nome
    opcao.textContent = nome
    campoImpressoraUsb.appendChild(opcao)
  }
  if (impressoraSelecionada) campoImpressoraUsb.value = impressoraSelecionada
}

function montarConfig() {
  return {
    nomeLoja: campoNome.value.trim(),
    enderecoLoja: campoEndereco.value.trim(),
    telefoneLoja: campoTelefoneLoja.value.trim(),
    token: campoToken.value.trim(),
    tipoConexao,
    impressoraHost: campoHost.value.trim() || "127.0.0.1",
    impressoraPorta: Number.parseInt(campoPorta.value, 10) || 9100,
    impressoraUsbNome: campoImpressoraUsb.value || "",
    nomeCompartilhamento: nomeCompartilhamentoAtual,
  }
}

async function carregar() {
  const config = await window.agenteEstoqueCaixa.lerConfig()
  campoNome.value = config.nomeLoja ?? ""
  campoEndereco.value = config.enderecoLoja ?? ""
  campoTelefoneLoja.value = config.telefoneLoja ?? ""
  campoToken.value = config.token ?? ""
  nomeCompartilhamentoAtual = config.nomeCompartilhamento ?? ""
  campoHost.value = config.impressoraHost ?? "127.0.0.1"
  campoPorta.value = String(config.impressoraPorta ?? 9100)
  selecionarTipoConexao(config.tipoConexao === "usb" ? "usb" : "rede")
  if (config.tipoConexao === "usb" && config.impressoraUsbNome) {
    await carregarImpressorasWindows()
    campoImpressoraUsb.value = config.impressoraUsbNome
  }

  const status = await window.agenteEstoqueCaixa.statusAtual()
  mostrarStatus(status)
}

botaoSincronizar.addEventListener("click", async () => {
  const token = campoToken.value.trim()
  if (!token) {
    mostrarMensagem("Cole o token antes de sincronizar.", "erro")
    return
  }
  botaoSincronizar.disabled = true
  const resultado = await window.agenteEstoqueCaixa.sincronizarDadosLoja(token)
  botaoSincronizar.disabled = false
  if (resultado.ok) {
    campoNome.value = resultado.dados.nomeLoja
    campoEndereco.value = resultado.dados.enderecoLoja
    campoTelefoneLoja.value = resultado.dados.telefoneLoja
    mostrarMensagem(`Sincronizado: ${resultado.dados.nomeLoja}`, "ok")
  } else {
    mostrarMensagem("Não achei uma loja com esse token.", "erro")
  }
})

botaoTipoRede.addEventListener("click", () => selecionarTipoConexao("rede"))
botaoTipoUsb.addEventListener("click", () => selecionarTipoConexao("usb"))
botaoAtualizarImpressoras.addEventListener("click", carregarImpressorasWindows)

botaoSalvar.addEventListener("click", async () => {
  const resultado = await window.agenteEstoqueCaixa.salvarConfig(montarConfig())
  if (resultado.config) {
    nomeCompartilhamentoAtual = resultado.config.nomeCompartilhamento ?? nomeCompartilhamentoAtual
  }
  if (resultado.avisoCompartilhamento) {
    mostrarMensagem(`Salvo, mas não deu pra compartilhar a impressora automaticamente: ${resultado.avisoCompartilhamento}`, "erro")
  } else {
    mostrarMensagem("Configuração salva.", "ok")
  }
})

botaoTestar.addEventListener("click", async () => {
  botaoTestar.disabled = true
  const resultado = await window.agenteEstoqueCaixa.imprimirTeste(montarConfig())
  botaoTestar.disabled = false
  if (resultado.ok) {
    mostrarMensagem("Cupom de teste enviado.", "ok")
  } else {
    mostrarMensagem(`Falha: ${resultado.erro}`, "erro")
  }
})

botaoDetectar.addEventListener("click", async () => {
  botaoDetectar.disabled = true
  botaoDetectar.textContent = "Procurando na rede..."
  resultadosDeteccao.className = ""
  resultadosDeteccao.innerHTML = ""

  const encontradas = await window.agenteEstoqueCaixa.detectarImpressoras()

  botaoDetectar.disabled = false
  botaoDetectar.textContent = "Detectar impressora na rede"

  if (encontradas.length === 0) {
    resultadosDeteccao.innerHTML = "<p>Nenhuma impressora encontrada na rede. Confira se ela está ligada e conectada, ou digite o IP manualmente.</p>"
    resultadosDeteccao.className = "visivel"
    return
  }

  for (const ip of encontradas) {
    const item = document.createElement("button")
    item.type = "button"
    item.textContent = ip
    item.addEventListener("click", () => {
      campoHost.value = ip
      campoPorta.value = "9100"
      resultadosDeteccao.className = ""
      resultadosDeteccao.innerHTML = ""
    })
    resultadosDeteccao.appendChild(item)
  }
  resultadosDeteccao.className = "visivel"
})

window.agenteEstoqueCaixa.aoAtualizarStatus(mostrarStatus)
carregar()
