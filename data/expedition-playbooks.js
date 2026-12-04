/**
 * Domínio estático e funções puras do Painel de Planejamento de Expedições (Fase 1).
 *
 * Módulo ES sem dependências externas ou de DOM: reúne estágios de sítios,
 * roteiros de licenciamento (Amazonas / Brasil / Pan-Amazônia / Remessa),
 * vocabulários de referência, checklists de campo (protocolo 3 partes + isolamento
 * vivo), modelos opt-in de sítios, herbários e licenças, além de helpers puros
 * para prazos, orçamentos, priorização de lacunas e matriz "Quando ir?".
 */

export const USD_BRL_DEFAULT = 5.17;

export const MONTHS_PT = [
  "Jan", "Fev", "Mar", "Abr", "Mai", "Jun",
  "Jul", "Ago", "Set", "Out", "Nov", "Dez",
];

export const CHECKLIST_PHASES = [
  { id: "pre", label: "Pré-campo", subtitle: "T-60d → T-1d · licenças, logística e kit 3 partes" },
  { id: "campo", label: "Em campo", subtitle: "Protocolo diário · 2 buscas, foto in situ e cadeia fria" },
  { id: "pos", label: "Pós-campo", subtitle: "D+0 → D+30 · isolamento BOD, vouchers, gastos e relatórios" },
];

export const PERMIT_STATUSES = [
  { id: "nao_iniciada", label: "Não iniciada", tone: "" },
  { id: "em_preparo", label: "Em preparo", tone: "b-warn" },
  { id: "solicitada", label: "Solicitada", tone: "b-blue" },
  { id: "aprovada", label: "Aprovada", tone: "b-good" },
  { id: "renovacao", label: "Renovação", tone: "b-warn" },
  { id: "expirada", label: "Expirada", tone: "b-crit" },
  { id: "negada", label: "Negada", tone: "b-crit" },
];

/* ================= 1. Estágios do ciclo de vida dos sítios ================= */

/**
 * Estágios de prontidão de uma localidade de campo.
 * `candidato` (lacuna/ideia) tem `countsAsPlanned: false` para não inflar
 * artificialmente a porcentagem de cobertura planejada no mapa.
 */
export const SITE_STAGES = [
  {
    id: "candidato",
    label: "Candidato (lacuna)",
    color: "#7c3aed",
    countsAsPlanned: false,
    desc: "Lacuna espacial/ecológica ou alvo em prospecção; não entra na cobertura planejada.",
  },
  {
    id: "mapeando",
    label: "Mapeando",
    color: "#64748b",
    countsAsPlanned: false,
    desc: "Sítio em levantamento de contatos, acesso, custos e requisitos de licença.",
  },
  {
    id: "licenca_pedida",
    label: "Licença pedida",
    color: "#d97706",
    countsAsPlanned: true,
    desc: "Autorização protocolada junto ao órgão gestor; entra na cobertura planejada.",
  },
  {
    id: "acesso_aberto",
    label: "Acesso aberto",
    color: "#0d9488",
    countsAsPlanned: true,
    desc: "Autorização vigente e logística pronta para agendar saídas recorrentes.",
  },
  {
    id: "agendada",
    label: "Agendada",
    color: "#2563eb",
    countsAsPlanned: true,
    desc: "Expedição confirmada com datas definidas no calendário.",
  },
  {
    id: "amostrada",
    label: "Amostrada",
    color: "#15803d",
    countsAsPlanned: false,
    desc: "Localidade já amostrada em campo (cobertura contabilizada pelas coletas).",
  },
];

/* ================= 2. Jurisdições & Roteiros de Licenciamento ================= */

export const PERMIT_PLAYBOOKS = {
  reserva_inpa: {
    id: "reserva_inpa",
    label: "Reserva do INPA (Ducke, ZF-2, Campina)",
    summary: "Requer cadastro anual do projeto na DISER/CTC Reservas do INPA, autorização SISBIO (material zoológico + fúngico) e cadastro SisGen de Acesso ao PG.",
    leadDays: 30,
    who: "DISER/INPA (Divisão de Suporte às Estações e Reservas) + CTC Reservas + ICMBio/SISBIO + CGEN/SisGen",
    portals: [
      { name: "INPA — Portal Institucional", url: "https://www.gov.br/inpa/pt-br" },
      { name: "SISBIO / ICMBio (SICAE)", url: "https://sicae.sisicmbio.icmbio.gov.br/" },
      { name: "SisGen / MMA", url: "https://sisgen.gov.br/" },
    ],
    requiredDocs: [
      "Carta de apresentação / anuência dos orientadores (CEZ / JPMA)",
      "Resumo do projeto e ficha de cadastro anual (CTC Reservas / DISER)",
      "Autorização SISBIO vigente cobrindo material zoológico (Hemiptera) e fúngico",
      "Relação da equipe, seguro pessoal (INPA/COCAP) e cartão de vacina (febre amarela)",
      "Solicitação de agendamento de entrada, alojamento e veículo (7–15 dias antes da saída)",
    ],
    steps: [
      "Protocolar o cadastro anual do projeto na DISER/CTC Reservas listando RFAD (Ducke), EEST ZF-2 e REBIO da Campina.",
      "Garantir licença SISBIO ativa cobrindo Hemiptera (zoológico), fungos e escavação manual de solo.",
      "Após aprovação anual, agendar cada entrada, alojamento e veículo com 7 a 15 dias de antecedência na DISER.",
      "Levar PDFs impressos e offline (DISER + SISBIO) na portaria da reserva.",
      "Entregar relatório anual de atividades à DISER e ao SISBIO e depositar vouchers no INPA / INPA-Fungos.",
    ],
    nuances: "PEGADINHA CRÍTICA: fungos fora de UCs federais exigiriam apenas Registro Voluntário, mas coletar o hospedeiro Hemiptera caracteriza material zoológico — tornando obrigatória a autorização completa de coleta e transporte do SISBIO em qualquer reserva do INPA. Declarar também escavação manual de solo para ninfas subterrâneas de Cicadidae nos métodos.",
    postTripDuty: "Relatório anual de atividades à DISER/INPA e Relatório Anual SISBIO; depósito de vouchers no Herbário INPA e culturas na coleção INPA-Fungos.",
  },

  pdbff: {
    id: "pdbff",
    label: "PDBFF (INPA / Smithsonian)",
    summary: "Exige aprovação pela Coordenação do PDBFF (INPA Campus II) com orçamento de taxa diária de manutenção, somada às licenças SISBIO (zoológico/fúngico) e SisGen.",
    leadDays: 30,
    who: "Escritório / Coordenação do PDBFF (INPA Campus II, Manaus) + ICMBio/SISBIO + CGEN/SisGen",
    portals: [
      { name: "INPA — Portal Institucional", url: "https://www.gov.br/inpa/pt-br" },
      { name: "SISBIO / ICMBio (SICAE)", url: "https://sicae.sisicmbio.icmbio.gov.br/" },
      { name: "SisGen / MMA", url: "https://sisgen.gov.br/" },
    ],
    requiredDocs: [
      "Proposta resumida e carta dos orientadores (CEZ / JPMA) para o Comitê Científico do PDBFF",
      "Orçamento formal da taxa diária de manutenção (acampamento, veículo 4x4, mateiro e alimentação)",
      "Autorização SISBIO vigente (Hemiptera + fungos + escavação manual de solo)",
      "Lista de participantes, seguro pessoal e vacinação em dia",
    ],
    steps: [
      "Submeter resumo do projeto e datas desejadas ao escritório do PDBFF (INPA Campus II).",
      "Solicitar cotação da taxa de manutenção dos acampamentos (km 41, Dimona, Cabo Frio, Colosso).",
      "Confirmar vigência do SISBIO zoológico/fúngico e cadastro SisGen.",
      "Alinhar logística de saída 4x4, mateiro e rancho com a coordenação do PDBFF.",
      "Enviar relatório anual ao PDBFF com lista de espécimes e agradecimentos institucionais.",
    ],
    nuances: "A taxa diária de manutenção do PDBFF costuma integrar 4x4, mateiro experiente, acampamento e alimentação — reduzindo contratações avulsas. Permanece obrigatória a licença SISBIO completa por causa do inseto hospedeiro (Hemiptera) e a declaração de escavação manual de solo (ninfas de Cicadidae).",
    postTripDuty: "Relatório anual de pesquisa ao PDBFF (citação da série de publicações PDBFF), relatório anual SISBIO e depósito de vouchers no INPA.",
  },

  uc_estadual_am: {
    id: "uc_estadual_am",
    label: "UC Estadual do Amazonas (SEMA-AM)",
    summary: "Autorização de pesquisa em UCs estaduais (RDS Uatumã, Tupé, Mamirauá/Amanã, PES Matupiri/Igapó-Açu) via SEMA-AM (Dec. 30.873/2010), alinhamento com gestor/base local, SISBIO e SisGen.",
    leadDays: 30,
    who: "SEMA-AM (protocolo@sema.am.gov.br) + Gestor local da UC / parceiros (IDSM em Mamirauá/Amanã; coordenação ATTO na RDS Uatumã)",
    portals: [
      { name: "SEMA-AM — Secretaria de Meio Ambiente", url: "https://www.sema.am.gov.br/" },
      { name: "SISBIO / ICMBio (SICAE)", url: "https://sicae.sisicmbio.icmbio.gov.br/" },
      { name: "SisGen / MMA", url: "https://sisgen.gov.br/" },
    ],
    requiredDocs: [
      "Modelo de Projeto de Pesquisa preenchido (Decreto AM nº 30.873/2010)",
      "Termo de Responsabilidade de Pesquisa assinado",
      "Atestado de Ciência sobre uso de embarcações/deslocamento (quando aplicável)",
      "RG/CPF da equipe, cronograma com datas exatas e comprovante de vacinação (febre amarela)",
      "Autorização SISBIO (coleta zoológica Hemiptera + fúngica) e anuência da instituição parceira (IDSM / ATTO)",
    ],
    steps: [
      "Contatar previamente o gestor da UC e instituição de apoio local (ex.: IDSM em Tefé ou coordenação ATTO) para validar datas e vagas.",
      "Enviar documentação completa do Dec. 30.873/2010 para protocolo@sema.am.gov.br (prazo oficial mínimo 5 dias úteis; prático 15–30 dias).",
      "Verificar se a autorização SISBIO cobre o município/estado e inclui coleta de Hemiptera + escavação manual de solo.",
      "Imprimir e salvar offline a autorização SEMA-AM e o SISBIO antes do embarque.",
      "Submeter relatório técnico à SEMA-AM e realizar devolutiva à gestão da UC.",
    ],
    nuances: "Embora o prazo legal mínimo da SEMA-AM seja de 5 dias úteis, na prática recomenda-se protocolar 15 a 30 dias antes. Fora de UC federal, o SISBIO completo continua obrigatório devido à coleta do hospedeiro Hemiptera (material zoológico) e à escavação manual de solo para ninfas de Cicadidae.",
    postTripDuty: "Relatório técnico obrigatório à SEMA-AM, devolutiva de resultados ao gestor da UC/comunidades e relatório anual SISBIO.",
  },

  uc_federal: {
    id: "uc_federal",
    label: "UC Federal (ICMBio / SISBIO)",
    summary: "Autorização de pesquisa e coleta em Unidades de Conservação Federais (PARNA Anavilhanas, PARNA Jaú, FLONA Tapajós, PARNA Serra do Divisor) via portal SISBIO/ICMBio + anuência do Chefe da UC + SisGen.",
    leadDays: 65,
    who: "ICMBio / SISBIO + Chefia da Unidade de Conservação Federal + CGEN/SisGen",
    portals: [
      { name: "SISBIO / ICMBio (SICAE)", url: "https://sicae.sisicmbio.icmbio.gov.br/" },
      { name: "ICMBio — Serviço de Autorização Científica", url: "https://www.gov.br/icmbio/pt-br/servicos/solicitacao-de-autorizacao-para-atividades-com-finalidade-cientifica" },
      { name: "SisGen / MMA", url: "https://sisgen.gov.br/" },
    ],
    requiredDocs: [
      "Solicitação no portal SISBIO indicando cada UC Federal, táxons-alvo (Hemiptera + Ophiocordyceps/Fungi) e equipe",
      "Descrição detalhada da metodologia (busca ativa 0–2 m + escavação manual de solo para ninfas de Cicadidae + coleta de substrato)",
      "Currículo Lattes atualizado do pesquisador responsável e orientador",
      "Comunicação prévia / agendamento de entrada com o Chefe da UC após emissão do SISBIO",
    ],
    steps: [
      "Protocolar solicitação ou inclusão de UC no SISBIO com pelo menos 65 dias corridos (45 dias úteis) de antecedência.",
      "Descrever explicitamente Hemiptera (zoológico), fungos entomopatogênicos, substrato vegetal/solo e escavação manual de solo com pá/faca de solo.",
      "Acompanhar o parecer do Chefe da UC no sistema e responder eventuais diligências rapidamente.",
      "Comunicar datas exatas de entrada à sede da UC e portar a autorização SISBIO impressa e offline no celular.",
      "Entregar o Relatório Anual de Atividades no SISBIO rigorosamente no prazo.",
    ],
    nuances: "Prazo regulamentar do SISBIO para UCs federais é de 45 dias úteis (~60–65 dias corridos) — peça com ≥ 2,5 meses de antecedência! Descreva explicitamente coleta de Hemiptera (zoológico) + fungos + escavação manual de solo para ninfas subterrâneas de cigarras. Atraso no relatório anual bloqueia novas autorizações e renovações.",
    postTripDuty: "Relatório Anual de Atividades no SISBIO obrigatório (inadimplência trava o CPF no sistema), envio de cópia/publicações à UC e depósito de vouchers no INPA.",
  },

  terra_indigena: {
    id: "terra_indigena",
    label: "Terra Indígena (FUNAI / FOIRN / CNPq)",
    summary: "Ingresso e pesquisa em Terras Indígenas (ex.: Alto Rio Negro) exigem anuência prévia das comunidades e organizações (FOIRN), Parecer de Mérito CNPq, autorização FUNAI (IN 01/PRESI/1995), SISBIO e SisGen.",
    leadDays: 120,
    who: "Coordenação Projeto 'Tsiino Hiwiida' (CEZ/INPA) + FUNAI (Presidência / CR Rio Negro) + FOIRN + CNPq + DSEI",
    portals: [
      { name: "FUNAI — Autorização de Ingresso em TI", url: "https://www.gov.br/funai/pt-br" },
      { name: "CNPq — Parecer de Mérito", url: "https://www.gov.br/cnpq/pt-br" },
      { name: "SISBIO / ICMBio (SICAE)", url: "https://sicae.sisicmbio.icmbio.gov.br/" },
      { name: "SisGen / MMA", url: "https://sisgen.gov.br/" },
    ],
    requiredDocs: [
      "Anuência prévia documentada das comunidades indígenas e organização representativa (FOIRN no Alto Rio Negro)",
      "Parecer de Mérito Científico emitido pelo CNPq",
      "Autorização de ingresso da Presidência da FUNAI (IN 01/PRESI/1995) — ou inclusão nominal na equipe executora do guarda-chuva CEZ",
      "Atestado de saúde e carteira de vacinação atualizada exigida pelo DSEI (febre amarela, tétano, hepatite, etc.)",
      "Autorização SISBIO (Hemiptera + fungos + solo) e enquadramento SisGen (PG vs. CTA)",
    ],
    steps: [
      "No Alto Rio Negro, verificar imediatamente com CEZ a inclusão nominal como equipe executora na licença guarda-chuva do projeto Amazônia+10 'Tsiino Hiwiida'.",
      "Para pedidos independentes, iniciar trâmite comunitário (FOIRN/lideranças) + CNPq + FUNAI com 4 a 6+ meses de antecedência.",
      "Regularizar exames médicos e carteira de vacinação conforme protocolo sanitário do DSEI.",
      "Conferir enquadramento na Lei 13.123/2015 (Patrimônio Genético puro vs. Conhecimento Tradicional Associado — CTA) no SisGen.",
      "Executar devolutiva comunitária acordada e protocolar relatórios finais à FUNAI, CNPq e SISBIO.",
    ],
    nuances: "No Alto Rio Negro, operar sob o guarda-chuva do projeto Amazônia+10 'Tsiino Hiwiida' (coord. CEZ) agiliza drasticamente o acesso — confirme sua inclusão nominal na equipe executora antes de comprar passagens! Atenção redobrada às regras da Lei 13.123/2015 (PG vs. CTA) e à obrigatoriedade do SISBIO zoológico (Hemiptera) + escavação manual de solo.",
    postTripDuty: "Devolutiva culturalmente adequada às comunidades/FOIRN, relatórios técnicos obrigatórios à FUNAI, CNPq e SISBIO, e atualização no SisGen.",
  },

  exterior: {
    id: "exterior",
    label: "Exterior — Pan-Amazônia (CO, EC, BO)",
    summary: "Expedições na Amazônia internacional (Colômbia, Equador, Bolívia) exigem instituição hospedeira local, licença nacional de pesquisa/coleta, licença de exportação/MTA e conformidade MAPA/VIGIAGRO na entrada no Brasil.",
    leadDays: 120,
    who: "Instituição/herbário parceiro local (CO: SINCHI/COAH/ANDES; EC: QCA/USFQ; BO: LPB) + autoridade ambiental nacional (ANLA/MADS, MAATE, MMAyA) + MAPA/VIGIAGRO",
    portals: [
      { name: "MAPA / VIGIAGRO — Importação Biológica", url: "https://www.gov.br/agricultura/pt-br/assuntos/vigilancia-agropecuaria" },
      { name: "Index Herbariorum (Parceiros)", url: "https://sweetgum.nybg.org/science/ih/" },
    ],
    requiredDocs: [
      "Carta-convite e acordo formal de colaboração com universidade ou herbário nacional anfitrião",
      "Permissão nacional de coleta científica (Colômbia: ANLA/MADS; Equador: MAATE; Bolívia: MMAyA)",
      "Permissão de exportação biológica e Material Transfer Agreement (MTA) do país de origem",
      "Anuência de importação / declaração fitossanitária (MAPA/VIGIAGRO) para ingresso de material no Brasil",
      "Passaporte, seguro-viagem internacional e Certificado Internacional de Vacinação (CIVP — febre amarela)",
    ],
    steps: [
      "Formalizar colaboração com pesquisador e herbário anfitrião local (ex.: COAH/ANDES na Colômbia, QCA/USFQ no Equador, LPB na Bolívia) 4–6 meses antes.",
      "Tramitar a licença nacional de coleta e o MTA por meio da instituição parceira.",
      "Depositar obrigatoriamente a série principal/duplicatas no herbário nacional do país anfitrião.",
      "Exportar preferencialmente tecido seco em sílica gel, DNA extraído e exsicatas desidratadas com MTA e declaração não-CITES.",
      "Declarar o material biológico no ingresso ao Brasil conforme normas do MAPA/VIGIAGRO.",
    ],
    nuances: "Evite transportar solo in natura ou culturas vivas através de fronteiras internacionais (alto rigor fitossanitário): priorize exsicatas secas, tecido fúngico/inseto em sílica gel e DNA extraído amparados por MTA. Em Araracuara (CO), focar na recoleta topotípica de O. araracuarensis e O. fulgoromorphila em parceria com micólogos locais.",
    postTripDuty: "Depósito obrigatório de duplicatas no herbário nacional anfitrião, relatório à autoridade ambiental estrangeira e coautoria/reconhecimento dos parceiros locais.",
  },

  remessa_exterior: {
    id: "remessa_exterior",
    label: "Remessa ao Exterior (SisGen + TTM)",
    summary: "Obrigatório antes de levar na bagagem ou despachar DNA, tecido em sílica, exsicatas ou culturas do Brasil para a UCPH (Dinamarca), Kew (UK) ou CBS (Países Baixos): SisGen Cadastro de Remessa + TTM (MTA).",
    leadDays: 45,
    who: "CGEN/SisGen + Curadoria INPA / INPA-Fungos + Instituição receptora (JPMA — UCPH / Kew / CBS)",
    portals: [
      { name: "SisGen / MMA (Cadastro de Remessa)", url: "https://sisgen.gov.br/" },
      { name: "INPA — Coleções Biológicas", url: "https://www.gov.br/inpa/pt-br" },
    ],
    requiredDocs: [
      "Cadastro de Acesso ao Patrimônio Genético (PG) ativo no SisGen",
      "Termo de Transferência de Material (TTM / MTA) assinado pelo representante legal do INPA e da instituição receptora (UCPH / K / CBS)",
      "Guia de Cadastro de Remessa emitida no SisGen",
      "Lista discriminada de amostras (códigos TAJ, espécie/gênero, tipo de tecido/DNA) e declaração não-CITES",
      "Carta oficial de curadoria atestando pesquisa acadêmica sem fins comerciais (alfândega / courier)",
    ],
    steps: [
      "Redigir e tramitar o Termo de Transferência de Material (TTM) entre o INPA e a UCPH (ou K/CBS) com ≥ 30–45 dias de antecedência.",
      "Concluir o Cadastro de Acesso ao PG no SisGen e registrar o Cadastro de Remessa vinculando o TTM assinado.",
      "Imprimir a Guia de Remessa do SisGen, lista de códigos TAJ e declaração não-CITES para acompanhar a caixa ou bagagem.",
      "Em caso de remessa por courier (DHL/FedEx), confirmar embalagem secundária e documentação alfandegária para DNA/sílica.",
      "Arquivar o comprovante de entrega/recebimento na instituição receptora e manter a rastreabilidade com os vouchers do INPA.",
    ],
    nuances: "CRÍTICO: o Cadastro de Remessa no SisGen + TTM assinado DEVE estar concluído ANTES de levar amostras no estágio PDSE (UCPH/Dinamarca — sequenciamento Illumina Villum) ou enviar por courier! Sem SisGen prévio há risco de infração administrativa (Decreto 8.772/2016). Se for apenas serviço técnico sem transferência de amostra (envio), ainda assim exige cadastro prévio de Envio no SisGen.",
    postTripDuty: "Confirmar recebimento institucional na UCPH/herbário receptor, vincular números de acesso GenBank/vouchers INPA e manter o cadastro SisGen atualizado.",
  },

  herbario: {
    id: "herbario",
    label: "Herbário / Coleção (Nacional ou Internacional)",
    summary: "Agendamento prévio com curadorias (FLOR, IAN, MPEG no Brasil; K, C/UCPH, CBS no exterior) para consulta presencial, empréstimos de tipos históricos e eventual amostragem destrutiva para museômica.",
    leadDays: 30,
    who: "Curador da coleção micológica (FLOR, IAN, K, C, CBS) + Orientadores (JPMA / CEZ) + Curadoria INPA",
    portals: [
      { name: "Index Herbariorum (NYBG)", url: "https://sweetgum.nybg.org/science/ih/" },
      { name: "speciesLink (Coleções Brasileiras)", url: "https://specieslink.net/" },
      { name: "SisGen / MMA (se levar material brasileiro)", url: "https://sisgen.gov.br/" },
    ],
    requiredDocs: [
      "E-mail formal de agendamento com o curador indicando datas e lista de espécimes/tipos-alvo",
      "Carta de apresentação dos orientadores (JPMA / CEZ) e vínculo de doutorado no INPA",
      "Solicitação específica de amostragem destrutiva (quando pretender extrair DNA/museômica de espécimes históricos)",
      "Guia de empréstimo institucional entre herbários (INPA ↔ coleção parceira) ou SisGen Remessa + TTM se transportar material brasileiro ao exterior",
    ],
    steps: [
      "Consultar catálogos online (speciesLink, MyCoPortal, Kew Data Portal, Herbarium C, CBS) e montar lista prioritária de espécimes-tipo.",
      "Contatar a curadoria com 30–45 dias de antecedência solicitando reserva de bancada, microscópio DIC e separação das exsicatas.",
      "Se houver plano de amostragem destrutiva para museômica, obter aprovação escrita do curador antes da viagem.",
      "Ao levar espécimes brasileiros para comparação na UCPH (estágio PDSE), concluir previamente SisGen Remessa + TTM.",
      "Deixar etiquetas de determinação (annotating slips) nos envelopes revisados e enviar resumo/sequências à curadoria.",
    ],
    nuances: "Visitas a herbários têm rubricas próprias no orçamento da proposta (US$ 2.000 nacionais — FLOR/IAN; US$ 5.000 internacionais — K/C/CBS) e não devem ser misturadas com a rubrica de expedições de campo (US$ 10.000). A consulta ao Herbarium C (UCPH) pode ser otimizada durante o estágio doutoral CAPES PDSE.",
    postTripDuty: "Atualizar determinações junto à curadoria, devolver eventuais empréstimos dentro do prazo e citar os acrônimos/números de tombo nos manuscritos.",
  },
};

export const JURISDICTIONS = Object.values(PERMIT_PLAYBOOKS).map(p => ({
  id: p.id,
  label: p.label,
  shortLabel: ({
    reserva_inpa: "Reserva INPA",
    pdbff: "PDBFF",
    uc_estadual_am: "UC Estadual AM",
    uc_federal: "UC Federal",
    terra_indigena: "Terra Indígena",
    exterior: "Exterior",
    remessa_exterior: "Remessa Exterior",
    herbario: "Herbário",
  })[p.id] || p.label,
  leadDays: p.leadDays,
}));

/* ================= 3. Enums de Referência ================= */

/** 8 Áreas de Endemismo (interflúvios) clássicas da Amazônia + Fora da Amazônia. */
export const BIOGEOG_INTERFLUVES = [
  { id: "guiana", label: "Guiana (Negro–Branco / Escudo das Guianas)", shortLabel: "Guiana", rivers: "Norte do Amazonas · Leste do Rio Negro" },
  { id: "imeri", label: "Imeri (Alto Rio Negro / Negro–Japurá)", shortLabel: "Imeri", rivers: "Norte do Solimões · Oeste do Rio Negro" },
  { id: "napo", label: "Napo (Norte do Solimões / CO–EC–PE)", shortLabel: "Napo", rivers: "Norte do Solimões/Amazonas · Oeste do Japurá/Caquetá" },
  { id: "inambari", label: "Inambari (Solimões–Madeira / Sudoeste)", shortLabel: "Inambari", rivers: "Sul do Solimões · Oeste do Madeira (AM, AC, BO, PE)" },
  { id: "rondonia", label: "Rondônia (Madeira–Tapajós)", shortLabel: "Rondônia", rivers: "Entre os rios Madeira e Tapajós" },
  { id: "tapajos", label: "Tapajós (Tapajós–Xingu)", shortLabel: "Tapajós", rivers: "Entre os rios Tapajós e Xingu" },
  { id: "xingu", label: "Xingu (Xingu–Tocantins)", shortLabel: "Xingu", rivers: "Entre os rios Xingu e Tocantins" },
  { id: "belem", label: "Belém (Leste do Tocantins)", shortLabel: "Belém", rivers: "Leste do Rio Tocantins até o Maranhão" },
  { id: "fora_amazonia", label: "Fora da Amazônia", shortLabel: "Fora da Amazônia", rivers: "Outros biomas / herbários fora do bioma" },
];

export const HABITATS = [
  { id: "terra_firme", label: "Floresta de Terra Firme", shortLabel: "Terra firme", priorityGap: false, desc: "Floresta não inundável sobre platôs e vertentes argilosas." },
  { id: "baixio_igarape", label: "Baixio / Margem de Igarapé", shortLabel: "Baixio / igarapé", priorityGap: false, desc: "Fundos de vale úmidos, barrancos e raízes tabulares — hotspot de Cicadidae." },
  { id: "campinarana", label: "Campinarana (areia branca)", shortLabel: "Campinarana", priorityGap: true, desc: "Florestas e campinas sobre solos arenosos oligotróficos (subamostrada)." },
  { id: "varzea", label: "Várzea (água branca)", shortLabel: "Várzea", priorityGap: true, desc: "Floresta alagável por rios barrentos/ricos em nutrientes (Solimões/Amazonas)." },
  { id: "igapo", label: "Igapó (água preta)", shortLabel: "Igapó", priorityGap: true, desc: "Floresta sazonalmente inundada por rios de águas pretas (Negro/Uatumã)." },
  { id: "borda_fragmento", label: "Borda / Fragmento Florestal", shortLabel: "Borda / fragmento", priorityGap: false, desc: "Bordas florestais, capoeiras e fragmentos experimentais (ex.: PDBFF)." },
];

export const ACCESS_MODES = [
  { id: "carro_proprio", label: "Carro próprio / aplicativo", shortLabel: "Carro próprio" },
  { id: "carro_inpa", label: "Veículo oficial INPA", shortLabel: "Carro INPA" },
  { id: "aluguel_4x4", label: "Aluguel 4x4 (ramais / BR-319)", shortLabel: "Aluguel 4x4" },
  { id: "voadeira", label: "Voadeira / rabeta", shortLabel: "Voadeira" },
  { id: "barco_recreio", label: "Barco de recreio / regional", shortLabel: "Barco recreio" },
  { id: "voo_regional", label: "Voo regional (Amazônia)", shortLabel: "Voo regional" },
  { id: "voo_internacional", label: "Voo internacional", shortLabel: "Voo internacional" },
];

export const BUDGET_CATEGORIES = [
  { id: "transporte_terrestre", label: "Transporte terrestre", desc: "Combustível, veículo INPA, balsa/pedágio e aluguel 4x4." },
  { id: "transporte_fluvial", label: "Transporte fluvial", desc: "Voadeira/rabeta, piloteiro, gasolina 2T + óleo náutico e barco recreio." },
  { id: "aereo_bagagem", label: "Aéreo & bagagem", desc: "Passagens regionais/internacionais e despacho de caixa térmica/equipamento." },
  { id: "equipe_local", label: "Equipe local", desc: "Diárias de parabotânico, mateiro, guia comunitário e cozinheira." },
  { id: "alimentacao_base", label: "Alimentação & base", desc: "Rancho/feira por pessoa/dia, taxa de alojamento (INPA/PDBFF/IDSM/pousada), água e gelo." },
  { id: "consumiveis_campo", label: "Consumíveis de campo (3 partes)", desc: "Sílica gel, CTAB, etanol 96%, tubos, potes, caixa térmica/gelox, pás de solo e placas PDA." },
  { id: "taxas_contingencia", label: "Taxas & contingência", desc: "Taxas de UC/manutenção, seguros e reserva técnica de 10–15% para imprevistos." },
];

/** Rubricas oficiais da proposta de doutorado (US$ 41.000 ≈ R$ 211.970 a US$ 1 = R$ 5,17). */
export const PROPOSAL_BUCKETS = [
  { id: "campo", label: "Expedições de campo", usd: 10000, brlRef: 51700, desc: "Expedições locais (Manaus/AM) e internacionais na Amazônia." },
  { id: "herbario_nac", label: "Herbários nacionais", usd: 2000, brlRef: 10340, desc: "Visitas a coleções brasileiras (FLOR, IAN, MPEG)." },
  { id: "herbario_int", label: "Herbários internacionais", usd: 5000, brlRef: 25850, desc: "Visitas e empréstimos de tipos históricos (Kew, Herbarium C, CBS)." },
  { id: "congresso", label: "Congressos científicos", usd: 2000, brlRef: 10340, desc: "Participação em eventos (IMC, CBMic e simpósios)." },
  { id: "lab_campo", label: "Sequenciamento, lab & insumos", usd: 20000, brlRef: 103400, desc: "Illumina (~25x), insumos de campo/cultura, kits DNA e primers PCR." },
  { id: "nuvem", label: "Computação em nuvem", usd: 2000, brlRef: 10340, desc: "Instâncias AWS/Azure para montagem genômica e filogenômica." },
];

export const FUNDING_SOURCES_DEFAULT = [
  { id: "villum", label: "Villum (JPMA)", fullName: "Villum Young Investigator Grant (Villum Fonden / UCPH — JPMA)", status: "ativo", scope: "Sequenciamento Illumina, componentes internacionais e colaboração UCPH." },
  { id: "tsiino_hiwiida", label: 'Amazônia+10 "Tsiino Hiwiida" (CEZ)', fullName: 'CNPq/CONFAP Amazônia+10 — Projeto "Tsiino Hiwiida" (CEZ)', status: "ativo", scope: "Expedições no Alto Rio Negro e logística associada." },
  { id: "capes_pdse", label: "CAPES PDSE", fullName: "CAPES PDSE — Doutorado Sanduíche na UCPH (Dinamarca)", status: "planejado", scope: "Estágio doutoral na UCPH e consulta ao Herbarium C." },
  { id: "fapeam", label: "FAPEAM", fullName: "FAPEAM — Editais estaduais de campo e pesquisa (AM)", status: "planejado", scope: "Expedições no Estado do Amazonas e custeio de campo." },
  { id: "cnpq_capes", label: "CNPq / CAPES", fullName: "CNPq / CAPES — Auxílios federais, bolsa e eventos", status: "planejado", scope: "Campo nacional, herbários brasileiros (FLOR/IAN) e congressos." },
  { id: "bolso_proprio", label: "Bolso próprio", fullName: "Recursos próprios (contrapartida / saídas curtas)", status: "ativo", scope: "Saídas bate-volta em Manaus e despesas sem rubrica ativa." },
];

/* ================= 4. Checklist de Campo em 3 Fases ================= */

export const FIELD_CHECKLIST_TEMPLATE = [
  // Pré-campo (T-60d → T-1d)
  {
    id: "pre_licencas",
    phase: "pre",
    tag: "Licenças",
    text: "Licenças vigentes em PDF impresso + offline no celular (SISBIO zoológico/fúngico, SisGen e autorização local DISER/PDBFF/SEMA/FUNAI).",
  },
  {
    id: "pre_logistica",
    phase: "pre",
    tag: "Logística",
    text: "Confirmar equipe local (parabotânico/mateiro/piloteiro), alojamento, veículo 4x4 ou voadeira, seguro INPA/COCAP e vacina de febre amarela.",
  },
  {
    id: "pre_kit_3partes",
    phase: "pre",
    tag: "3 partes",
    text: "Conferir kit 3 partes: câmera macro + flash/difusor + pilhas/SD, lupa 10–20×, pinças, tesoura de poda (substrato) e etiquetas TAJ à prova d'água.",
  },
  {
    id: "pre_kit_solo",
    phase: "pre",
    tag: "Subterrâneo",
    text: "Separar kit de busca subterrânea (ninfas de Cicadidae): pá/faca de solo, régua para profundidade de emergência e potes rígidos.",
  },
  {
    id: "pre_cadeia_fria",
    phase: "pre",
    tag: "Cultura & DNA",
    text: "Preparar cadeia fria e preservação dupla de DNA: caixa térmica/isopor + gelox, potes ventilados, sílica gel indicadora, tubos com CTAB e etanol 96%.",
  },
  {
    id: "pre_placas_pda",
    phase: "pre",
    tag: "Laboratório",
    text: "Deixar placas PDA/PSA (+ antibiótico) pré-vertidas ou insumos prontos no laboratório para isolamento fresco imediato no retorno.",
  },
  {
    id: "pre_pwa_offline",
    phase: "pre",
    tag: "Offline",
    text: "Testar o app offline no celular (PWA sincronizado), baixar mapas/trilhas offline (Avenza/Organic Maps) e carregar powerbank.",
  },

  // Em campo (Protocolo diário)
  {
    id: "campo_duas_estrategias",
    phase: "campo",
    tag: "Estratégias",
    text: "Executar as 2 estratégias: superfície 0–2 m (folhas, troncos, musgos — Auchenorrhyncha/Heteroptera) e solo/barrancos/raízes tabulares (ninfas de Cicadidae).",
  },
  {
    id: "campo_foto_insitu",
    phase: "campo",
    tag: "Foto in situ",
    text: "Fotografar o conjunto intacto in situ (macro antes de perturbar): postura de fixação, estroma, identidade do hospedeiro e microhabitat.",
  },
  {
    id: "campo_registro_taj",
    phase: "campo",
    tag: "Dados",
    text: "Registrar no app o código TAJ, GPS (≤10 m), modo de busca (superfície vs. solo) e profundidade de emergência (quando subterrâneo).",
  },
  {
    id: "campo_3_partes",
    phase: "campo",
    tag: "3 partes",
    text: "Coletar as 3 partes casadas por cadáver individual (Obj. 5 cofilogenia): fungo (estroma fértil) + hospedeiro (pernas/cabeça preservadas p/ DNA) + substrato.",
  },
  {
    id: "campo_escavacao",
    phase: "campo",
    tag: "Subterrâneo",
    text: "Na escavação manual de ninfas subterrâneas, manter intacta a conexão estroma–hospedeiro e anotar profundidade e posição do cadáver.",
  },
  {
    id: "campo_fresco_frio",
    phase: "campo",
    tag: "Cultura & DNA",
    text: "Manter estromas férteis frescos refrigerados e úmidos (cooler/gelox) para isolamento; garantir subamostra de DNA em sílica gel + backup em CTAB.",
  },
  {
    id: "campo_backup_gastos",
    phase: "campo",
    tag: "Rotina",
    text: "No fim do dia: fazer backup das fotos RAW, revisar os códigos TAJ anotados e guardar comprovantes dos gastos reais de campo.",
  },

  // Pós-campo (D+0 → D+30)
  {
    id: "pos_isolamento",
    phase: "pos",
    tag: "Cultura",
    text: "URGENTE (D+0/D+1): refrigerar espécimes frescos e iniciar isolamento (disparo de ascósporos ou conídios em PDA/PSA) → incubadora BOD 25 °C no escuro (12 sem.).",
  },
  {
    id: "pos_dna_secagem",
    phase: "pos",
    tag: "Voucher & DNA",
    text: "Finalizar secagem das exsicatas, conferir backups de DNA (sílica + CTAB) de fungo e hospedeiro e sincronizar coletas offline do PWA.",
  },
  {
    id: "pos_fotos_qualidade",
    phase: "pos",
    tag: "Dados",
    text: "Subir pastas de fotos (TAJ___) no Google Drive, associar links em Coletas e rodar a auditoria de Qualidade dos dados.",
  },
  {
    id: "pos_etiquetas_inpa",
    phase: "pos",
    tag: "Herbário",
    text: "Imprimir etiquetas de herbário (12×7 cm) e preparar depósito de vouchers no Herbário INPA e culturas validadas na coleção INPA-Fungos.",
  },
  {
    id: "pos_financeiro",
    phase: "pos",
    tag: "Orçamento",
    text: "Fechar a prestação de contas lançando as despesas reais da expedição vinculadas à fonte de fomento correspondente.",
  },
  {
    id: "pos_relatorios",
    phase: "pos",
    tag: "Licenças",
    text: "Registrar e acompanhar prazos dos relatórios pós-campo obrigatórios (SISBIO anual, DISER/PDBFF, SEMA-AM ou devolutiva FUNAI/FOIRN).",
  },
];

/* ================= 5. Portfólio Opt-In de Sítios Amazônicos ================= */

export const STARTER_SITES = [
  /* ---- Núcleo Manaus (recorrentes na proposta) ---- */
  {
    templateKey: "ducke",
    name: "Reserva Florestal Adolpho Ducke (RFAD — INPA)",
    aliases: "ducke, rfad, reserva ducke, km 26, am-010",
    lat: -2.958,
    lon: -59.932,
    radius: 6,
    stage: "mapeando",
    jurisdiction: "reserva_inpa",
    biogeog: "guiana",
    stateCountry: "AM, Brasil",
    habitats: ["terra_firme", "baixio_igarape", "borda_fragmento"],
    accessModes: ["carro_proprio", "carro_inpa"],
    travelTime: "35–45 min do INPA (AM-010, km 26)",
    wetMonths: [11, 12, 1, 2, 3, 4, 5, 6],
    blockedMonths: [],
    accessNotes: "Rodovia AM-010 asfaltada até a portaria (km 26). Grade PPBio de 64 km² com trilhas abertas e alojamento. Permite bate-volta com isolamento fresco no mesmo dia no INPA.",
    highValueNote: "Sítio núcleo do doutorado (grade PPBio 64 km²): ideal para amostragens recorrentes de superfície (0–2 m) e escavação de ninfas subterrâneas de Cicadidae com retorno no mesmo dia para BOD 25 °C.",
    contacts: [
      { role: "Gestão / Reservas", name: "DISER / INPA (Administração RFAD)", info: "Cadastro anual do projeto (CTC Reservas) e agendamento de entrada/alojamento com carta CEZ/JPMA" },
    ],
    defaultGrant: "fapeam",
    rateCard: {
      defaultDays: 2,
      defaultTeam: 2,
      groundPerTrip: 70,
      groundTripLabel: "Combustível ida/volta (AM-010, Manaus ↔ Ducke)",
      guidePerDay: 200,
      guideLabel: "Diária parabotânico / mateiro (opcional em bate-volta)",
      foodPerPersonDay: 60,
      lodgingPerPersonDay: 30,
      lodgingLabel: "Taxa de apoio / alojamento RFAD",
      consumablesPerDay: 40,
      contingencyPct: 0.10,
      notes: "Bate-volta 1 dia sem mateiro sai por ~R$ 170; campanha de 4 dias com mateiro ~R$ 1.850.",
    },
  },
  {
    templateKey: "zf2_cuieiras",
    name: "REBIO Cuieiras / EEST ZF-2 (INPA)",
    aliases: "zf2, zf-2, cuieiras, eest, rebio cuieiras, torre k34",
    lat: -2.589,
    lon: -60.115,
    radius: 10,
    stage: "mapeando",
    jurisdiction: "reserva_inpa",
    biogeog: "guiana",
    stateCountry: "AM, Brasil",
    habitats: ["terra_firme", "baixio_igarape", "campinarana"],
    accessModes: ["carro_inpa", "aluguel_4x4"],
    travelTime: "1h30–2h (BR-174 km 50 + ~34 km ramal ZF-2)",
    wetMonths: [11, 12, 1, 2, 3, 4, 5, 6],
    blockedMonths: [],
    accessNotes: "BR-174 asfaltada até o km 50 + ramal de terra da ZF-2 (exige 4x4 no pico chuvoso fev–mai). Base LBA/AmazonFACE equipada com alojamento, cozinha e energia elétrica.",
    highValueNote: "Sítio núcleo do doutorado: floresta primária contínua com baixios amplos, manchas de campinarana e base estruturada (LBA/AmazonFACE) próxima a Manaus.",
    contacts: [
      { role: "Gestão / Base", name: "DISER / INPA — EEST ZF-2 (LBA / AmazonFACE)", info: "Agendamento de veículo 4x4 e alojamento na base ZF-2 via DISER/INPA" },
    ],
    defaultGrant: "fapeam",
    rateCard: {
      defaultDays: 3,
      defaultTeam: 2,
      groundPerTrip: 180,
      groundTripLabel: "Combustível 4x4 (BR-174 + ramal ZF-2)",
      groundPerDay: 350,
      groundDayLabel: "Diária veículo 4x4 (zerar se usar carro INPA)",
      guidePerDay: 200,
      foodPerPersonDay: 70,
      lodgingPerPersonDay: 50,
      lodgingLabel: "Taxa de alojamento EEST ZF-2",
      consumablesPerDay: 45,
      contingencyPct: 0.10,
      notes: "Se houver veículo oficial INPA disponível, remover a diária de aluguel 4x4.",
    },
  },
  {
    templateKey: "pdbff",
    name: "PDBFF (INPA/Smithsonian)",
    aliases: "pdbff, bdffp, km 41, dimona, cabo frio, colosso, porto alegre",
    lat: -2.4,
    lon: -59.88,
    radius: 15,
    stage: "mapeando",
    jurisdiction: "pdbff",
    biogeog: "guiana",
    stateCountry: "AM, Brasil",
    habitats: ["terra_firme", "borda_fragmento", "baixio_igarape"],
    accessModes: ["carro_inpa", "aluguel_4x4"],
    travelTime: "1h30–2h30 (BR-174 + ramais dos acampamentos km 41 / Dimona)",
    wetMonths: [11, 12, 1, 2, 3, 4, 5, 6],
    blockedMonths: [],
    accessNotes: "Acesso via BR-174 + ramais de terra (4x4 obrigatório). Solicitar aprovação científica e orçamento de taxa diária de manutenção ao escritório do PDBFF (INPA Campus II).",
    highValueNote: "Paisagem experimental de fragmentação florestal: permite comparar assembleias de Ophiocordyceps entre bordas/fragmentos (1–100 ha) e floresta contínua (km 41).",
    contacts: [
      { role: "Coordenação Científica", name: "Escritório PDBFF (INPA Campus II)", info: "Submissão do resumo do projeto e orçamento da taxa de manutenção (4x4, mateiro, rancho e acampamento)" },
    ],
    defaultGrant: "fapeam",
    rateCard: {
      defaultDays: 4,
      defaultTeam: 2,
      groundPerTrip: 220,
      groundTripLabel: "Traslado / combustível ramais PDBFF",
      guidePerDay: 220,
      guideLabel: "Mateiro PDBFF (verificar se incluso na taxa de manutenção)",
      foodPerPersonDay: 85,
      lodgingPerPersonDay: 140,
      lodgingLabel: "Taxa diária de manutenção PDBFF (acampamento / apoio)",
      lodgingPerDayAllDays: true,
      consumablesPerDay: 45,
      contingencyPct: 0.10,
      notes: "A taxa de manutenção do PDBFF pode englobar 4x4, rancho e mateiro conforme cotação oficial.",
    },
  },
  {
    templateKey: "campina",
    name: "REBIO da Campina (INPA)",
    aliases: "campina, rebio campina, br-174 km 45, campinarana inpa",
    lat: -2.592,
    lon: -60.031,
    radius: 4,
    stage: "mapeando",
    jurisdiction: "reserva_inpa",
    biogeog: "guiana",
    stateCountry: "AM, Brasil",
    habitats: ["campinarana", "terra_firme"],
    accessModes: ["carro_proprio", "carro_inpa"],
    travelTime: "50 min do INPA (BR-174 asfaltada, km 45)",
    wetMonths: [11, 12, 1, 2, 3, 4, 5, 6],
    blockedMonths: [],
    accessNotes: "Acesso direto pela margem da BR-174 asfaltada (km 45). Custo mínimo de deslocamento; ideal para bate-volta com isolamento vivo no mesmo dia no INPA.",
    highValueNote: "Contraste rápido e barato de campinarana de areia branca junto a Manaus: solo arenoso facilita escavação de ninfas subterrâneas de cigarras e testa fidelidade por habitat.",
    contacts: [
      { role: "Gestão / Reservas", name: "DISER / INPA (REBIO da Campina)", info: "Inclusa no mesmo cadastro anual DISER/INPA de Ducke e ZF-2" },
    ],
    defaultGrant: "bolso_proprio",
    rateCard: {
      defaultDays: 1,
      defaultTeam: 2,
      groundPerTrip: 110,
      groundTripLabel: "Combustível ida/volta (BR-174, km 45)",
      guidePerDay: 200,
      guideLabel: "Parabotânico / mateiro (opcional em bate-volta)",
      foodPerPersonDay: 55,
      consumablesPerDay: 40,
      contingencyPct: 0.10,
      notes: "Bate-volta rápido com retorno no mesmo dia para isolamento fresco em BOD 25 °C.",
    },
  },

  /* ---- Expedição Bandeira Financiada ---- */
  {
    templateKey: "alto_rio_negro",
    name: 'Alto Rio Negro — Projeto "Tsiino Hiwiida"',
    aliases: "alto rio negro, sao gabriel da cachoeira, sgc, tsiino hiwiida, uaupes, icana, ti alto rio negro",
    lat: -0.13,
    lon: -67.089,
    radius: 45,
    stage: "mapeando",
    jurisdiction: "terra_indigena",
    biogeog: "imeri",
    stateCountry: "AM, Brasil",
    habitats: ["campinarana", "igapo", "terra_firme", "baixio_igarape"],
    accessModes: ["voo_regional", "voadeira", "barco_recreio"],
    travelTime: "2h30 voo Manaus–SGC (+ 2–8h voadeira até comunidades)",
    wetMonths: [3, 4, 5, 6, 7, 8],
    blockedMonths: [],
    accessNotes: "Clima sempre úmido sem seca rígida (pico de chuvas mar–ago; cheia máxima jun–jul submerge igapós mas facilita acesso fluvial a cachoeiras/igarapés). Confirmar inclusão na licença FUNAI/FOIRN do projeto Tsiino Hiwiida (CEZ).",
    highValueNote: 'Expedição bandeira financiada pelo CNPq/CONFAP Amazônia+10 "Tsiino Hiwiida" (CEZ): cobre o interflúvio Imeri com vastas campinaranas, igapós e floresta de terra firme.',
    contacts: [
      { role: "Coordenação (PI)", name: "Charles E. Zartman (CEZ — INPA)", info: 'Coordenação do projeto Amazônia+10 "Tsiino Hiwiida" e inclusão na licença guarda-chuva FUNAI/FOIRN' },
      { role: "Organização Indígena", name: "FOIRN / CR Rio Negro (SGC)", info: "Alinhamento comunitário, guias locais e logística fluvial em São Gabriel da Cachoeira" },
    ],
    defaultGrant: "tsiino_hiwiida",
    rateCard: {
      defaultDays: 10,
      defaultTeam: 2,
      airPerPerson: 2200,
      airLabel: "Voo regional Manaus ↔ São Gabriel da Cachoeira + despacho caixa térmica",
      boatPerDay: 550,
      boatDayLabel: "Voadeira + piloteiro + gasolina 2T/óleo náutico",
      guidePerDay: 220,
      guideLabel: "Guia comunitário / mateiro local",
      foodPerPersonDay: 90,
      lodgingPerPersonDay: 80,
      lodgingLabel: "Pousada em SGC / apoio de base comunitária",
      consumablesPerTrip: 250,
      consumablesPerDay: 55,
      contingencyPct: 0.15,
      notes: "Custos principais cobertos pela rubrica do projeto Amazônia+10 'Tsiino Hiwiida' (CEZ).",
    },
  },

  /* ---- Candidatos de Lacuna — Amazonas & Pan-Amazônia ---- */
  {
    templateKey: "rds_uatuma_atto",
    name: "RDS Uatumã / ATTO",
    aliases: "uatuma, rds uatuma, atto, torre atto, sao sebastiao do uatuma",
    lat: -2.144,
    lon: -59.0,
    radius: 20,
    stage: "candidato",
    jurisdiction: "uc_estadual_am",
    biogeog: "guiana",
    stateCountry: "AM, Brasil",
    habitats: ["terra_firme", "campinarana", "igapo", "baixio_igarape"],
    accessModes: ["aluguel_4x4", "voadeira"],
    travelTime: "3h30–4h30 (AM-010/AM-240 + ramal + travessia rio Uatumã)",
    wetMonths: [12, 1, 2, 3, 4, 5, 6],
    blockedMonths: [],
    accessNotes: "Acesso terrestre até o porto do rio Uatumã + travessia de voadeira até a base ATTO. Na cheia (mai–jul), o igapó fica submerso, mas terra firme e campinaranas seguem acessíveis. Requer SEMA-AM + coordenação ATTO.",
    highValueNote: "Estação científica ATTO (INPA/Max Planck) no Escudo das Guianas com infraestrutura consolidada combinando terra firme, campinarana e igapó.",
    contacts: [
      { role: "Gestão UC", name: "SEMA-AM — Gestão RDS do Uatumã", info: "protocolo@sema.am.gov.br (Dec. 30.873/2010)" },
      { role: "Base Científica", name: "Coordenação Logística ATTO (INPA)", info: "Reserva de vagas, barco de travessia e alojamento na base ATTO" },
    ],
    defaultGrant: "fapeam",
    rateCard: {
      defaultDays: 5,
      defaultTeam: 2,
      groundPerTrip: 320,
      groundPerDay: 350,
      groundDayLabel: "Veículo 4x4 até porto do Uatumã",
      boatPerTrip: 450,
      boatTripLabel: "Travessia e deslocamentos fluviais no rio Uatumã",
      guidePerDay: 200,
      foodPerPersonDay: 80,
      lodgingPerPersonDay: 90,
      lodgingLabel: "Taxa de base / alojamento ATTO ou pousada local",
      consumablesPerDay: 45,
      contingencyPct: 0.12,
    },
  },
  {
    templateKey: "rds_tupe_puranga",
    name: "RDS Tupé / Puranga Conquista",
    aliases: "tupe, rds tupe, puranga conquista, baixo rio negro",
    lat: -3.042,
    lon: -60.252,
    radius: 12,
    stage: "candidato",
    jurisdiction: "uc_estadual_am",
    biogeog: "guiana",
    stateCountry: "AM, Brasil",
    habitats: ["igapo", "terra_firme", "baixio_igarape"],
    accessModes: ["voadeira"],
    travelTime: "45 min–1h30 de voadeira saindo de Manaus (Marina do Davi)",
    wetMonths: [11, 12, 1, 2, 3, 4, 5, 6],
    blockedMonths: [5, 6, 7],
    accessNotes: "Saída rápida da Marina do Davi (Manaus). De maio a julho a cheia do Rio Negro submerge o solo do igapó (inviabilizando busca de solo/serrapilheira nessa fitofisionomia); nov–abr une chuvas e piso acessível.",
    highValueNote: "Igapó de água preta mais acessível a partir de Manaus (com retorno no mesmo dia para isolamento vivo em BOD), fechando lacuna de floresta alagável a baixo custo.",
    contacts: [
      { role: "Gestão UC", name: "SEMA-AM (RDS Puranga Conquista) / SEMMAS (RDS Tupé)", info: "protocolo@sema.am.gov.br + contato prévio com lideranças comunitárias" },
    ],
    defaultGrant: "fapeam",
    rateCard: {
      defaultDays: 2,
      defaultTeam: 2,
      boatPerDay: 420,
      boatDayLabel: "Voadeira + piloteiro + gasolina 2T (Marina do Davi ↔ Tupé/Puranga)",
      guidePerDay: 180,
      guideLabel: "Guia comunitário local",
      foodPerPersonDay: 65,
      lodgingPerPersonDay: 60,
      consumablesPerDay: 40,
      contingencyPct: 0.10,
    },
  },
  {
    templateKey: "rds_mamiraua_amana",
    name: "RDS Mamirauá / Amanã",
    aliases: "mamiraua, amana, idsm, tefe, varzea solimoes",
    lat: -2.95,
    lon: -64.85,
    radius: 30,
    stage: "candidato",
    jurisdiction: "uc_estadual_am",
    biogeog: "imeri",
    stateCountry: "AM, Brasil",
    habitats: ["varzea", "terra_firme", "igapo"],
    accessModes: ["voo_regional", "barco_recreio", "voadeira"],
    travelTime: "1h15 voo Manaus–Tefé (ou ~16h lancha) + 1h30 voadeira",
    wetMonths: [11, 12, 1, 2, 3, 4, 5],
    blockedMonths: [5, 6, 7],
    accessNotes: "Articular apoio científico com o IDSM (Tefé) + autorização SEMA-AM. Entre maio e julho a cheia do Solimões inunda quase toda a várzea de Mamirauá; nov–abr combina chuvas com solo exposto (Amanã mantém terra firme o ano todo).",
    highValueNote: "Referência sul-americana de floresta de várzea (água branca) com base científica do IDSM — preenche lacuna de habitat alagável rico em nutrientes.",
    contacts: [
      { role: "Apoio Científico", name: "IDSM — Instituto de Desenvolvimento Sustentável Mamirauá (Tefé)", info: "Solicitação de apoio logístico/flutuante junto à Diretoria Técnico-Científica" },
      { role: "Gestão UC", name: "SEMA-AM (RDS Mamirauá e RDS Amanã)", info: "protocolo@sema.am.gov.br" },
    ],
    defaultGrant: "fapeam",
    rateCard: {
      defaultDays: 7,
      defaultTeam: 2,
      airPerPerson: 1100,
      airLabel: "Voo regional Manaus ↔ Tefé (ou lancha expresso ~R$ 450)",
      boatPerDay: 480,
      boatDayLabel: "Voadeira + piloteiro + gasolina 2T (setor Mamirauá/Amanã)",
      guidePerDay: 200,
      foodPerPersonDay: 85,
      lodgingPerPersonDay: 110,
      lodgingLabel: "Flutuante IDSM / pousada em Tefé",
      consumablesPerTrip: 180,
      consumablesPerDay: 45,
      contingencyPct: 0.12,
    },
  },
  {
    templateKey: "pes_matupiri_br319",
    name: "PES Matupiri / RDS Igapó-Açu (BR-319)",
    aliases: "matupiri, igapo-acu, br-319, br319, purus madeira, ppbio br-319",
    lat: -4.65,
    lon: -61.2,
    radius: 25,
    stage: "candidato",
    jurisdiction: "uc_estadual_am",
    biogeog: "inambari",
    stateCountry: "AM, Brasil",
    habitats: ["terra_firme", "campinarana", "baixio_igarape", "igapo"],
    accessModes: ["aluguel_4x4", "carro_inpa"],
    travelTime: "5–8h via balsa Ceasa + BR-319 (dependente das condições do trecho do meio)",
    wetMonths: [11, 12, 1, 2, 3, 4, 5],
    blockedMonths: [2, 3, 4],
    accessNotes: "Travessia de balsa (Ceasa–Careiro) + BR-319. No pico chuvoso (fev–abr), atoleiros severos bloqueiam ou encarecem muito o deslocamento; melhores janelas são início (nov–jan) e fim das chuvas (mai–jun) com 4x4. Módulos PPBio facilitam amostragem.",
    highValueNote: "Porta terrestre para o interflúvio Purus–Madeira (Inambari) com módulos PPBio em terra firme e campinaranas da BR-319 — grande lacuna ao sul do Amazonas.",
    contacts: [
      { role: "Gestão UC", name: "SEMA-AM — Mosaico BR-319 (PES Matupiri / RDS Igapó-Açu)", info: "protocolo@sema.am.gov.br" },
      { role: "Pesquisa", name: "Rede PPBio Amazônia Ocidental (INPA)", info: "Informações atualizadas de trilhas/módulos e condição da BR-319" },
    ],
    defaultGrant: "fapeam",
    rateCard: {
      defaultDays: 5,
      defaultTeam: 2,
      groundPerTrip: 580,
      groundTripLabel: "Combustível + balsa Ceasa–Careiro (ida/volta BR-319)",
      groundPerDay: 420,
      groundDayLabel: "Diária caminhonete 4x4 preparada para ramal",
      guidePerDay: 200,
      foodPerPersonDay: 80,
      lodgingPerPersonDay: 80,
      lodgingLabel: "Base comunitária / pousada na BR-319",
      consumablesPerTrip: 150,
      consumablesPerDay: 45,
      contingencyPct: 0.15,
    },
  },
  {
    templateKey: "parna_anavilhanas",
    name: "PARNA Anavilhanas",
    aliases: "anavilhanas, novo airao, arquipelago anavilhanas",
    lat: -2.62,
    lon: -60.945,
    radius: 20,
    stage: "candidato",
    jurisdiction: "uc_federal",
    biogeog: "guiana",
    stateCountry: "AM, Brasil",
    habitats: ["igapo", "terra_firme", "campinarana"],
    accessModes: ["carro_proprio", "carro_inpa", "voadeira"],
    travelTime: "2h30 estrada asfaltada até Novo Airão (AM-352) + 20–40 min voadeira",
    wetMonths: [11, 12, 1, 2, 3, 4, 5, 6],
    blockedMonths: [5, 6, 7],
    accessNotes: "Rodovia AM-352 asfaltada até Novo Airão (~180 km) + voadeira para ilhas do arquipélago. Exige SISBIO para UC Federal (≥ 65 dias antes) + anuência da chefia. Cheia do Rio Negro (mai–jul) submerge o igapó insular.",
    highValueNote: "Maior arquipélago fluvial de águas pretas acessível por estrada a 2h30 de Manaus — excelente contraste entre ilhas de igapó e terra firme.",
    contacts: [
      { role: "Chefia UC", name: "ICMBio — PARNA de Anavilhanas (Novo Airão)", info: "Anuência via portal SISBIO + alinhamento operacional com a sede em Novo Airão" },
    ],
    defaultGrant: "fapeam",
    rateCard: {
      defaultDays: 3,
      defaultTeam: 2,
      groundPerTrip: 240,
      groundTripLabel: "Combustível Manaus ↔ Novo Airão (AM-352)",
      boatPerDay: 450,
      boatDayLabel: "Voadeira + piloteiro + gasolina 2T (arquipélago)",
      guidePerDay: 200,
      foodPerPersonDay: 80,
      lodgingPerPersonDay: 110,
      lodgingLabel: "Pousada / alojamento em Novo Airão",
      consumablesPerDay: 45,
      contingencyPct: 0.10,
    },
  },
  {
    templateKey: "parna_jau",
    name: "PARNA Jaú",
    aliases: "jau, parna jau, rio jau, unini",
    lat: -1.9,
    lon: -61.6,
    radius: 35,
    stage: "candidato",
    jurisdiction: "uc_federal",
    biogeog: "imeri",
    stateCountry: "AM, Brasil",
    habitats: ["igapo", "terra_firme", "campinarana", "baixio_igarape"],
    accessModes: ["carro_inpa", "barco_recreio", "voadeira"],
    travelTime: "2h30 até Novo Airão + 8–14h barco/voadeira pelo Rio Negro e Rio Jaú",
    wetMonths: [12, 1, 2, 3, 4, 5, 6],
    blockedMonths: [6, 7],
    accessNotes: "Acesso fluvial saindo de Novo Airão até a base do ICMBio no Rio Jaú. Exige SISBIO para UC Federal (≥ 65 dias antes) e agendamento com a gestão. Na cheia máxima (jun–jul) os igapós ficam inundados.",
    highValueNote: "Grande bloco contínuo e íntegro no interflúvio Negro–Solimões (Imeri) reunindo igapós, campinaranas e terra firme de baixíssima perturbação.",
    contacts: [
      { role: "Chefia UC", name: "ICMBio — NGI Novo Airão / PARNA do Jaú", info: "Autorização via SISBIO + agendamento da base flutuante/alojamento no Rio Jaú" },
    ],
    defaultGrant: "cnpq_capes",
    rateCard: {
      defaultDays: 7,
      defaultTeam: 2,
      groundPerTrip: 240,
      groundTripLabel: "Traslado terrestre Manaus ↔ Novo Airão",
      boatPerTrip: 1200,
      boatTripLabel: "Traslado de barco regional / combustível Novo Airão ↔ Rio Jaú",
      boatPerDay: 450,
      boatDayLabel: "Voadeira de apoio + gasolina 2T nos igarapés do Jaú",
      guidePerDay: 220,
      foodPerPersonDay: 85,
      lodgingPerPersonDay: 70,
      lodgingLabel: "Apoio de base ICMBio / comunitária",
      consumablesPerTrip: 200,
      consumablesPerDay: 50,
      contingencyPct: 0.15,
    },
  },
  {
    templateKey: "flona_tapajos",
    name: "FLONA Tapajós (PA)",
    aliases: "tapajos, flona tapajos, santarem, belterra, km 67, km 83",
    lat: -3.05,
    lon: -54.95,
    radius: 25,
    stage: "candidato",
    jurisdiction: "uc_federal",
    biogeog: "tapajos",
    stateCountry: "PA, Brasil",
    habitats: ["terra_firme", "baixio_igarape", "borda_fragmento"],
    accessModes: ["voo_regional", "aluguel_4x4", "voadeira"],
    travelTime: "1h15 voo Manaus–Santarém + 1h–1h30 pela BR-163 até Belterra / km 67",
    wetMonths: [12, 1, 2, 3, 4, 5],
    blockedMonths: [],
    accessNotes: "Voo direto Manaus–Santarém (ou barco ~36h) + BR-163 asfaltada até Belterra e km 67/83 (base LBA/UFOPA). Estação seca marcada (jul–nov); pico fúngico jan–mai. Requer SISBIO para UC Federal.",
    highValueNote: "Melhor ponto de acesso ao interflúvio Tapajós–Xingu (Amazônia Oriental) para testar estrutura biogeográfica leste–oeste (Obj. 4) — pode ser combinada com visita ao herbário IAN (PA).",
    contacts: [
      { role: "Chefia UC", name: "ICMBio — FLONA do Tapajós (Santarém/Belterra)", info: "Autorização via SISBIO (≥ 65 dias) + alinhamento com base km 67 / UFOPA" },
    ],
    defaultGrant: "cnpq_capes",
    rateCard: {
      defaultDays: 6,
      defaultTeam: 2,
      airPerPerson: 1150,
      airLabel: "Voo regional Manaus ↔ Santarém + bagagem despachada",
      groundPerTrip: 220,
      groundPerDay: 320,
      groundDayLabel: "Veículo local / 4x4 (Santarém ↔ km 67/83)",
      guidePerDay: 200,
      foodPerPersonDay: 85,
      lodgingPerPersonDay: 110,
      lodgingLabel: "Alojamento base km 67 / pousada em Belterra",
      consumablesPerTrip: 180,
      consumablesPerDay: 45,
      contingencyPct: 0.12,
    },
  },
  {
    templateKey: "parna_serra_divisor",
    name: "PARNA Serra do Divisor (AC)",
    aliases: "serra do divisor, parna serra do divisor, cruzeiro do sul, acre, rio moa",
    lat: -7.45,
    lon: -73.68,
    radius: 30,
    stage: "candidato",
    jurisdiction: "uc_federal",
    biogeog: "inambari",
    stateCountry: "AC, Brasil",
    habitats: ["terra_firme", "baixio_igarape", "varzea"],
    accessModes: ["voo_regional", "voadeira"],
    travelTime: "Voo Manaus → Rio Branco → Cruzeiro do Sul + 4–6h voadeira pelo Rio Moa",
    wetMonths: [10, 11, 12, 1, 2, 3, 4],
    blockedMonths: [8, 9],
    accessNotes: "Sudoeste amazônico com chuvas antecipadas (out–abr). No auge da seca (ago–set), o alto Rio Moa fica muito raso e a frutificação cai fortemente. Requer SISBIO para UC Federal com ≥ 65 dias.",
    highValueNote: "Hotspot de endemismo no extremo oeste brasileiro (Inambari / transição pré-andina), cobrindo uma das maiores lacunas geográficas do bioma.",
    contacts: [
      { role: "Chefia UC", name: "ICMBio — PARNA da Serra do Divisor (Cruzeiro do Sul, AC)", info: "Autorização via SISBIO + agendamento com associação de barqueiros/pousadas do Rio Moa" },
    ],
    defaultGrant: "cnpq_capes",
    rateCard: {
      defaultDays: 8,
      defaultTeam: 2,
      airPerPerson: 2400,
      airLabel: "Voo regional Manaus ↔ Cruzeiro do Sul (AC) + despacho caixa térmica",
      boatPerTrip: 1400,
      boatTripLabel: "Voadeira ida/volta Cruzeiro do Sul ↔ bases do Rio Moa (gasolina + piloteiro)",
      guidePerDay: 220,
      foodPerPersonDay: 90,
      lodgingPerPersonDay: 110,
      lodgingLabel: "Pousada comunitária no Rio Moa / Cruzeiro do Sul",
      consumablesPerTrip: 220,
      consumablesPerDay: 50,
      contingencyPct: 0.15,
    },
  },
  {
    templateKey: "araracuara_leticia",
    name: "Araracuara / Leticia (CO)",
    aliases: "araracuara, leticia, amacayacu, caqueta, colombia, tabatinga",
    lat: -0.61,
    lon: -72.39,
    radius: 35,
    stage: "candidato",
    jurisdiction: "exterior",
    biogeog: "napo",
    stateCountry: "Amazonas/Caquetá, Colômbia",
    habitats: ["terra_firme", "campinarana", "baixio_igarape"],
    accessModes: ["voo_internacional", "voo_regional", "voadeira"],
    travelTime: "Voo Manaus–Tabatinga (1h45) → Leticia ou voo via Bogotá → Araracuara",
    wetMonths: [3, 4, 5, 6, 7, 8, 9, 10],
    blockedMonths: [],
    accessNotes: "Amazônia colombiana superúmida (pico mar–jul). Requer parceria formal com instituição colombiana (SINCHI/COAH ou Universidad de los Andes), licença ANLA/MADS e permissão de exportação/MTA.",
    highValueNote: "LOCALIDADE-TIPO de Ophiocordyceps araracuarensis (Cicadidae) e O. fulgoromorphila (Fulgoridae) (Sanjuan et al. 2015) — alvo prioritário máximo para material topotípico, culturas e genomas!",
    contacts: [
      { role: "Parceria Local", name: "Instituto SINCHI (COAH) / Universidad de los Andes (Bogotá/Leticia)", info: "Articulação com micólogos colombianos para licença ANLA/MADS e MTA" },
    ],
    defaultGrant: "villum",
    rateCard: {
      defaultDays: 10,
      defaultTeam: 2,
      airPerPerson: 3400,
      airLabel: "Voos Manaus ↔ Tabatinga/Leticia ou Bogotá ↔ Araracuara",
      boatPerDay: 500,
      boatDayLabel: "Voadeira e deslocamentos locais (Caquetá / Amazonas)",
      guidePerDay: 250,
      foodPerPersonDay: 110,
      lodgingPerPersonDay: 140,
      consumablesPerTrip: 300,
      consumablesPerDay: 55,
      feesPerTrip: 500,
      feesLabel: "Taxas de exportação / seguro viagem internacional",
      contingencyPct: 0.15,
    },
  },
  {
    templateKey: "tiputini_yasuni",
    name: "Tiputini / Yasuní (EC)",
    aliases: "tiputini, yasuni, tbs, orellana, equador, ecuador",
    lat: -0.638,
    lon: -76.15,
    radius: 20,
    stage: "candidato",
    jurisdiction: "exterior",
    biogeog: "napo",
    stateCountry: "Orellana, Equador",
    habitats: ["terra_firme", "varzea", "baixio_igarape"],
    accessModes: ["voo_internacional", "voo_regional", "voadeira"],
    travelTime: "Voo internacional → Quito → El Coca + 5–6h barco/carro/canoa até TBS",
    wetMonths: [3, 4, 5, 6, 7, 8, 9, 10, 11],
    blockedMonths: [],
    accessNotes: "Amazônia equatoriana úmida o ano todo (pico mar–jul). Requer parceria com USFQ (Tiputini) ou PUCE/QCA (Yasuní), autorização MAATE e contrato de acesso/exportação (MTA) com 4–6 meses de antecedência.",
    highValueNote: "Centro de endemismo Napo com registros prévios de O. araracuarensis e O. fulgoromorphila e riquíssima fauna de Hemiptera em floresta hiperdiversa.",
    contacts: [
      { role: "Estação Biológica", name: "Tiputini Biodiversity Station (USFQ) / Estación Yasuní (PUCE)", info: "Reserva de estação, carta de apoio para permissão MAATE e depósito de duplicatas no QCA" },
    ],
    defaultGrant: "villum",
    rateCard: {
      defaultDays: 10,
      defaultTeam: 2,
      airPerPerson: 4200,
      airLabel: "Voo internacional Manaus ↔ Quito ↔ El Coca",
      boatPerTrip: 1200,
      boatTripLabel: "Traslado fluvial + terrestre El Coca ↔ Estação Tiputini/Yasuní",
      guidePerDay: 240,
      foodPerPersonDay: 110,
      lodgingPerPersonDay: 280,
      lodgingLabel: "Diária estação biológica TBS/Yasuní (alojamento + refeições)",
      consumablesPerTrip: 300,
      consumablesPerDay: 55,
      feesPerTrip: 600,
      feesLabel: "Taxas MAATE / seguro viagem internacional",
      contingencyPct: 0.15,
    },
  },
  {
    templateKey: "madidi_riberalta",
    name: "Madidi / Riberalta (BO)",
    aliases: "madidi, riberalta, rurrenabaque, beni, bolivia, la paz",
    lat: -13.2,
    lon: -67.95,
    radius: 35,
    stage: "candidato",
    jurisdiction: "exterior",
    biogeog: "inambari",
    stateCountry: "Beni/La Paz, Bolívia",
    habitats: ["terra_firme", "varzea", "baixio_igarape"],
    accessModes: ["voo_internacional", "voo_regional", "voadeira"],
    travelTime: "Voo internacional → La Paz / Santa Cruz → Riberalta ou Rurrenabaque + barco",
    wetMonths: [11, 12, 1, 2, 3, 4],
    blockedMonths: [7, 8, 9],
    accessNotes: "Amazônia boliviana (planície do Beni / baixo Rio Madidi) com estação chuvosa marcada de nov a abr e seca intensa jul–set. Requer parceria com Herbario Nacional de Bolivia (LPB) e autorização MMAyA + SERNAP.",
    highValueNote: "Extremo sudoeste amazônico (Inambari) com registros de O. fulgoromorphila na Bolívia — crucial para calibrar difusão espaço-temporal (Obj. 4).",
    contacts: [
      { role: "Parceria Local", name: "Herbario Nacional de Bolivia (LPB / UMSA) + SERNAP (PN Madidi)", info: "Autorização de pesquisa MMAyA/SERNAP, MTA e duplicatas no LPB" },
    ],
    defaultGrant: "villum",
    rateCard: {
      defaultDays: 10,
      defaultTeam: 2,
      airPerPerson: 3600,
      airLabel: "Voo internacional Manaus ↔ La Paz/Santa Cruz ↔ Rurrenabaque/Riberalta",
      boatPerDay: 450,
      boatDayLabel: "Barco/voadeira local (Rio Beni / baixo Madidi)",
      guidePerDay: 200,
      foodPerPersonDay: 95,
      lodgingPerPersonDay: 130,
      consumablesPerTrip: 280,
      consumablesPerDay: 50,
      feesPerTrip: 500,
      feesLabel: "Taxas SERNAP/MMAyA e seguro internacional",
      contingencyPct: 0.15,
    },
  },
];

/* ================= 6. Herbários-Alvo da Proposta ================= */

export const STARTER_HERBARIA = [
  {
    templateKey: "herb_flor",
    code: "FLOR",
    name: "FLOR — Herbário da UFSC",
    institution: "Universidade Federal de Santa Catarina (UFSC)",
    location: "Florianópolis, SC, Brasil",
    bucket: "herbario_nac",
    jurisdiction: "herbario",
    lat: -27.6009,
    lon: -48.5194,
    estCostUsd: 1000,
    estCostBrl: 5170,
    defaultGrant: "cnpq_capes",
    portalUrl: "https://specieslink.net/",
    contacts: [
      { role: "Curadoria Micológica", name: "Herbário FLOR — Setor de Fungos (UFSC / MIND.Funga)", info: "Agendar visita com 30 dias de antecedência e solicitar acesso a exsicatas de Hypocreales/Ophiocordyceps" },
    ],
    targetMaterial: "Coleções brasileiras de fungos entomopatogênicos e exsicatas de referência de Ophiocordyceps neotropicais associadas a Hemiptera e grupos irmãos.",
    notes: "Rubrica 'Herbários nacionais' (US$ 2.000 compartilhados com IAN). Verificar política de amostragem destrutiva antes da viagem.",
  },
  {
    templateKey: "herb_ian",
    code: "IAN",
    name: "IAN — Herbário da Embrapa Amazônia Oriental",
    institution: "Embrapa Amazônia Oriental",
    location: "Belém, PA, Brasil",
    bucket: "herbario_nac",
    jurisdiction: "herbario",
    lat: -1.4372,
    lon: -48.4459,
    estCostUsd: 1000,
    estCostBrl: 5170,
    defaultGrant: "cnpq_capes",
    portalUrl: "https://specieslink.net/",
    contacts: [
      { role: "Curadoria", name: "Herbário IAN — Embrapa Amazônia Oriental (Belém, PA)", info: "Agendamento institucional prévio; possível combinar na mesma viagem com MPEG ou FLONA Tapajós" },
    ],
    targetMaterial: "Acervo histórico amazônico de fungos entomopatogênicos e registros antigos da Amazônia Oriental (Pará / Belém / Tapajós).",
    notes: "Rubrica 'Herbários nacionais' (US$ 2.000). Ótima sinergia logística se combinada com coleta na Amazônia Oriental ou consulta ao MPEG.",
  },
  {
    templateKey: "herb_k",
    code: "K",
    name: "K — Fungarium do Royal Botanic Gardens, Kew",
    institution: "Royal Botanic Gardens, Kew",
    location: "Londres / Richmond, Reino Unido",
    bucket: "herbario_int",
    jurisdiction: "herbario",
    lat: 51.4787,
    lon: -0.2956,
    estCostUsd: 2600,
    estCostBrl: 13442,
    defaultGrant: "villum",
    portalUrl: "https://www.kew.org/science/collections-and-resources/collections/fungarium",
    contacts: [
      { role: "Curadoria Fungarium", name: "Kew Fungarium Visitor Desk (K)", info: "Solicitar agendamento e eventual autorização de amostragem destrutiva (museômica) com ≥ 45 dias" },
    ],
    targetMaterial: "Tipos históricos e coleções clássicas de Ophiocordyceps em Hemiptera (Petch, Massee, Evans e registros tropicais históricos) para revisão morfológica e museômica.",
    notes: "Rubrica 'Herbários internacionais' (US$ 5.000). Pode ser combinada durante a estadia europeia (estágio UCPH na Dinamarca) para reduzir custo de passagem aérea.",
  },
  {
    templateKey: "herb_c",
    code: "C",
    name: "C — Herbarium C (UCPH / NHMD)",
    institution: "Natural History Museum of Denmark — University of Copenhagen (UCPH)",
    location: "Copenhague, Dinamarca",
    bucket: "herbario_int",
    jurisdiction: "herbario",
    lat: 55.6872,
    lon: 12.5766,
    estCostUsd: 800,
    estCostBrl: 4136,
    defaultGrant: "capes_pdse",
    portalUrl: "https://snm.ku.dk/english/collections/botany/",
    contacts: [
      { role: "Orientação / Curadoria", name: "João Paulo Machado de Araújo (JPMA — UCPH / NHMD)", info: "Acesso integrado durante o estágio doutoral (CAPES PDSE) e colaboração Villum" },
    ],
    targetMaterial: "Coleções micológicas históricas do NHMD e material de referência de Ophiocordyceps do grupo JPMA para microscopia DIC, museômica e sequenciamento Illumina.",
    notes: "Otimizar durante o estágio doutoral na UCPH (CAPES PDSE). ATENÇÃO: concluir SisGen Cadastro de Remessa + TTM antes de transportar material brasileiro para Copenhague!",
  },
  {
    templateKey: "herb_cbs",
    code: "CBS",
    name: "CBS — Westerdijk Fungal Biodiversity Institute",
    institution: "Westerdijk Fungal Biodiversity Institute (KNAW)",
    location: "Utrecht, Países Baixos",
    bucket: "herbario_int",
    jurisdiction: "herbario",
    lat: 52.0856,
    lon: 5.1778,
    estCostUsd: 1600,
    estCostBrl: 8272,
    defaultGrant: "villum",
    portalUrl: "https://wi.knaw.nl/",
    contacts: [
      { role: "Coleção / Fungário", name: "Westerdijk Institute — CBS Culture Collection & Fungarium", info: "Consultar catálogo de linhagens vivas/exsicatas de Ophiocordyceps e verificar MTA para empréstimo ou visita" },
    ],
    targetMaterial: "Linhagens-tipo, culturas vivas de referência e exsicatas de Ophiocordyceps associados a Hemiptera (especialmente táxons asiáticos/globais para comparação taxonômica e filogenômica).",
    notes: "Rubrica 'Herbários internacionais' (US$ 5.000). Viável como deslocamento curto de trem/voo a partir de Copenhague durante o estágio na UCPH.",
  },
];

/* ================= 7. Modelos Opt-In de Licenças ================= */

export const STARTER_PERMITS = [
  {
    templateKey: "permit_sisbio_nacional",
    title: "SISBIO — Coleta e Transporte (Hemiptera + Ophiocordyceps)",
    type: "sisbio",
    jurisdiction: "uc_federal",
    agency: "ICMBio / SISBIO",
    protocolNo: "",
    status: "nao_iniciada",
    contactName: "Portal SISBIO / ICMBio",
    contactEmail: "",
    portalUrl: "https://sicae.sisicmbio.icmbio.gov.br/",
    leadDays: 65,
    requestedAt: "",
    validFrom: "",
    validTo: "",
    reportDue: "",
    reportDone: false,
    allBrazil: true,
    siteTemplateKeys: [],
    docLink: "",
    steps: [
      "Solicitar autorização de coleta e transporte de material zoológico (Hemiptera) + fúngico (Ophiocordyceps) no SISBIO.",
      "Declarar explicitamente escavação manual de solo (ninfas subterrâneas de Cicadidae) e coleta de substrato.",
      "Listar as UCs federais de interesse (Anavilhanas, Jaú, Tapajós, Serra do Divisor) caso planejadas.",
      "Salvar o PDF assinado para uso impresso e offline no celular em todas as saídas.",
      "Entregar o Relatório Anual de Atividades no SISBIO dentro do prazo (evita bloqueio do CPF).",
    ],
    notes: "Obrigatória em todo o Brasil: mesmo fora de UCs federais, coletar o inseto hospedeiro (Hemiptera) configura material zoológico e exige licença SISBIO completa.",
  },
  {
    templateKey: "permit_sisgen_acesso",
    title: "SisGen — Cadastro de Acesso ao Patrimônio Genético (PG)",
    type: "sisgen_acesso",
    jurisdiction: "reserva_inpa",
    agency: "CGEN / MMA (SisGen)",
    protocolNo: "",
    status: "nao_iniciada",
    contactName: "Representante Institucional SisGen / INPA",
    contactEmail: "",
    portalUrl: "https://sisgen.gov.br/",
    leadDays: 15,
    requestedAt: "",
    validFrom: "",
    validTo: "",
    reportDue: "",
    reportDone: false,
    allBrazil: true,
    siteTemplateKeys: [],
    docLink: "",
    steps: [
      "Vincular o projeto de doutorado ao cadastro institucional do INPA no SisGen.",
      "Registrar atividades de acesso ao PG (taxonomia integrativa, isolamento em cultura e sequenciamento/genômica).",
      "Verificar enquadramento PG vs. CTA (atenção especial para coletas em Terra Indígena).",
      "Manter o número do cadastro atualizado para publicações, GenBank e pedidos de Remessa ao exterior.",
    ],
    notes: "Exigido pela Lei 13.123/2015 antes da divulgação de resultados, depósito no GenBank ou remessa de amostras ao exterior.",
  },
  {
    templateKey: "permit_inpa_diser",
    title: "Cadastro Anual INPA / DISER (Ducke, ZF-2, Campina)",
    type: "inpa_diser",
    jurisdiction: "reserva_inpa",
    agency: "INPA — DISER / CTC Reservas",
    protocolNo: "",
    status: "nao_iniciada",
    contactName: "DISER / INPA (Reservas e Estações)",
    contactEmail: "",
    portalUrl: "https://www.gov.br/inpa/pt-br",
    leadDays: 30,
    requestedAt: "",
    validFrom: "",
    validTo: "",
    reportDue: "",
    reportDone: false,
    allBrazil: false,
    siteTemplateKeys: ["ducke", "zf2_cuieiras", "campina"],
    docLink: "",
    steps: [
      "Obter carta de apresentação dos orientadores (CEZ / JPMA).",
      "Protocolar o cadastro anual do projeto no CTC Reservas / DISER cobrindo RFAD (Ducke), EEST ZF-2 e REBIO da Campina.",
      "Anexar autorização SISBIO, relação da equipe, seguro pessoal e comprovante de vacina de febre amarela.",
      "Agendar cada saída, alojamento e veículo com 7–15 dias de antecedência após aprovação anual.",
      "Submeter o relatório anual de atividades à DISER.",
    ],
    notes: "Com o cadastro anual vigente, saídas recorrentes em Ducke, ZF-2 e Campina exigem apenas agendamento prévio de 7 a 15 dias.",
  },
  {
    templateKey: "permit_sisgen_remessa_ucph",
    title: "SisGen Cadastro de Remessa + TTM (UCPH — Dinamarca)",
    type: "sisgen_remessa",
    jurisdiction: "remessa_exterior",
    agency: "CGEN / SisGen + Curadoria INPA + UCPH",
    protocolNo: "",
    status: "nao_iniciada",
    contactName: "Curadoria INPA / JPMA (UCPH)",
    contactEmail: "",
    portalUrl: "https://sisgen.gov.br/",
    leadDays: 45,
    requestedAt: "",
    validFrom: "",
    validTo: "",
    reportDue: "",
    reportDone: false,
    allBrazil: false,
    siteTemplateKeys: [],
    docLink: "",
    steps: [
      "Preparar o Termo de Transferência de Material (TTM / MTA) entre o INPA e a Universidade de Copenhague (UCPH).",
      "Colher assinaturas institucionais (INPA e UCPH) no TTM.",
      "Registrar o Cadastro de Remessa no SisGen (vinculado ao Cadastro de Acesso PG) ANTES do embarque ou despacho.",
      "Emitir guia SisGen, lista de amostras TAJ, carta de curadoria e declaração não-CITES.",
      "Arquivar rastreio e confirmação de recebimento na UCPH.",
    ],
    notes: "CRÍTICO: finalizar ANTES do estágio PDSE ou envio de DNA, tecido em sílica gel, exsicatas ou culturas para a Dinamarca (corridas Illumina Villum).",
  },
  {
    templateKey: "permit_tsiino_hiwiida_funai",
    title: 'Inclusão Equipe "Tsiino Hiwiida" / FUNAI — Alto Rio Negro',
    type: "funai_ti",
    jurisdiction: "terra_indigena",
    agency: "FUNAI / FOIRN / CNPq (via CEZ — Amazônia+10)",
    protocolNo: "",
    status: "nao_iniciada",
    contactName: "Charles E. Zartman (CEZ) / CR Rio Negro",
    contactEmail: "",
    portalUrl: "https://www.gov.br/funai/pt-br",
    leadDays: 90,
    requestedAt: "",
    validFrom: "",
    validTo: "",
    reportDue: "",
    reportDone: false,
    allBrazil: false,
    siteTemplateKeys: ["alto_rio_negro"],
    docLink: "",
    steps: [
      'Confirmar com CEZ a vigência da autorização guarda-chuva FUNAI/FOIRN/CNPq do projeto Amazônia+10 "Tsiino Hiwiida".',
      "Enviar documentos pessoais, vínculo INPA e carteira de vacinação (DSEI) para inclusão nominal como equipe executora.",
      "Confirmar cobertura da coleta de fungos entomopatogênicos, Hemiptera hospedeiros e escavação manual de solo.",
      "Alinhar enquadramento PG vs. CTA no SisGen antes da viagem.",
      "Cumprir devolutiva comunitária e relatórios finais (FUNAI/CNPq/SISBIO).",
    ],
    notes: "Permite operar sob o guarda-chuva institucional do projeto Tsiino Hiwiida; para um pedido novo independente na FUNAI (IN 01/PRESI/1995), planejar 120–180+ dias.",
  },
];

/* ================= 8. Funções Puras de Cálculo & Inteligência ================= */

const DAY_MS = 86400000;
const RARE_HABITATS = new Set(HABITATS.filter(h => h.priorityGap).map(h => h.id));
const ACTIVE_DEFAULT_GRANTS = new Set(
  FUNDING_SOURCES_DEFAULT.filter(g => g.status === "ativo" && g.id !== "bolso_proprio").map(g => g.id),
);

function localTodayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function parseISODateUTC(iso) {
  if (!iso || typeof iso !== "string") return null;
  const trimmed = iso.trim();
  const m = trimmed.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const da = m[3] ? Number(m[3]) : 1;
  if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
  const ms = Date.UTC(y, mo - 1, da);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== da) return null;
  return ms;
}

function formatUTCISO(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function formatBRDate(iso) {
  if (!iso || iso.length < 10) return iso || "";
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function toNumberCoord(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  if (typeof v === "string") {
    const s = v.trim().replace(",", ".");
    if (!s) return NaN;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }
  return NaN;
}

function toSet(val) {
  if (!val) return new Set();
  if (val instanceof Set) return val;
  if (Array.isArray(val)) return new Set(val.filter(Boolean));
  if (typeof val === "object") return new Set(Object.keys(val).filter(k => val[k]));
  return new Set();
}

/**
 * Calcula a data-limite recomendada ("Pedir até") subtraindo `leadDays` da data de início.
 * Usa aritmética UTC sobre datas YYYY-MM-DD para evitar desvios de fuso horário (Manaus UTC-4).
 *
 * @param {string} startISO Data de início da expedição (YYYY-MM-DD ou YYYY-MM).
 * @param {number} leadDays Antecedência necessária em dias corridos.
 * @param {string} [todayISO] Data de referência opcional (YYYY-MM-DD) para testes determinísticos.
 * @returns {{ deadlineISO: string, daysRemaining: number|null, urgent: boolean, overdue: boolean }}
 */
export function calcLeadDeadline(startISO, leadDays, todayISO) {
  const startMs = parseISODateUTC(startISO);
  if (startMs === null) {
    return { deadlineISO: "", daysRemaining: null, urgent: false, overdue: false };
  }
  const lead = Math.max(0, Math.round(Number(leadDays) || 0));
  const deadlineMs = startMs - lead * DAY_MS;
  const deadlineISO = formatUTCISO(deadlineMs);
  const refMs = parseISODateUTC(todayISO || localTodayISO()) ?? parseISODateUTC(localTodayISO());
  const daysRemaining = Math.round((deadlineMs - refMs) / DAY_MS);
  const overdue = daysRemaining < 0;
  const urgent = daysRemaining >= 0 && daysRemaining <= 14;
  return { deadlineISO, daysRemaining, urgent, overdue };
}

/**
 * Gera uma estimativa itemizada (`budgetItems[]` planejados em BRL) a partir da tabela
 * de custos reutilizável (`site.rateCard`), número de dias, tamanho da equipe e fonte padrão.
 *
 * @param {object} rateCard Tabela de custos do sítio (`site.rateCard`).
 * @param {number} [days] Número de dias da expedição (mínimo 1).
 * @param {number} [teamSize] Número de pesquisadores/pessoas na equipe (mínimo 1).
 * @param {string} [defaultGrant] Identificador ou rótulo da fonte de fomento padrão.
 * @returns {Array<{ category: string, label: string, qty: number, unit: string, unitBrl: number, plannedBrl: number, grantId: string, bucket: string }>}
 */
export function buildBudgetFromRateCard(rateCard, days, teamSize, defaultGrant) {
  if (!rateCard || typeof rateCard !== "object") return [];
  const d = Math.max(1, Math.round(Number(days) || Number(rateCard.defaultDays) || 1));
  const t = Math.max(1, Math.round(Number(teamSize) || Number(rateCard.defaultTeam) || 1));
  const nights = rateCard.lodgingPerDayAllDays ? d : Math.max(0, d - 1);
  const grantId = defaultGrant || rateCard.defaultGrant || "";
  const items = [];

  const pushItem = (category, label, qty, unit, unitBrl, bucket = "campo") => {
    const q = Number(qty) || 0;
    const u = Number(unitBrl) || 0;
    const plannedBrl = Math.round(q * u);
    if (plannedBrl <= 0) return;
    items.push({ category, label, qty: q, unit, unitBrl: u, plannedBrl, grantId, bucket });
  };

  // 1. Transporte terrestre
  if (rateCard.groundPerTrip > 0) {
    pushItem("transporte_terrestre", rateCard.groundTripLabel || "Transporte terrestre (combustível / traslado)", 1, "viagem", rateCard.groundPerTrip);
  }
  if (rateCard.groundPerDay > 0) {
    pushItem("transporte_terrestre", rateCard.groundDayLabel || "Veículo 4x4 / diária terrestre", d, "dia", rateCard.groundPerDay);
  }

  // 2. Transporte fluvial
  if (rateCard.boatPerTrip > 0) {
    pushItem("transporte_fluvial", rateCard.boatTripLabel || "Traslado fluvial (barco / voadeira)", 1, "viagem", rateCard.boatPerTrip);
  }
  if (rateCard.boatPerDay > 0) {
    pushItem("transporte_fluvial", rateCard.boatDayLabel || "Voadeira + piloteiro + gasolina 2T/óleo", d, "dia", rateCard.boatPerDay);
  }

  // 3. Aéreo & bagagem
  if (rateCard.airPerPerson > 0) {
    pushItem("aereo_bagagem", rateCard.airLabel || "Passagem aérea + despacho de caixa térmica", t, "pessoa", rateCard.airPerPerson);
  }

  // 4. Equipe local
  if (rateCard.guidePerDay > 0) {
    pushItem("equipe_local", rateCard.guideLabel || "Parabotânico / mateiro / guia local", d, "diária", rateCard.guidePerDay);
  }

  // 5. Alimentação & base
  if (rateCard.foodPerPersonDay > 0) {
    pushItem("alimentacao_base", rateCard.foodLabel || "Rancho, alimentação, água e gelo", d * t, "pessoa·dia", rateCard.foodPerPersonDay);
  }
  if (rateCard.lodgingPerPersonDay > 0 && nights > 0) {
    pushItem("alimentacao_base", rateCard.lodgingLabel || "Alojamento / taxa de base / pousada", nights * t, "pessoa·noite", rateCard.lodgingPerPersonDay);
  }

  // 6. Consumíveis de campo (3 partes)
  const consBucket = rateCard.consumablesBucket || "campo";
  if (rateCard.consumablesPerTrip > 0) {
    pushItem("consumiveis_campo", rateCard.consumablesTripLabel || "Kit base de consumíveis (sílica, CTAB, tubos, gelox)", 1, "viagem", rateCard.consumablesPerTrip, consBucket);
  }
  if (rateCard.consumablesPerDay > 0) {
    pushItem("consumiveis_campo", rateCard.consumablesDayLabel || "Consumíveis diários de coleta (3 partes + placas PDA)", d, "dia", rateCard.consumablesPerDay, consBucket);
  }

  // 7. Taxas & contingência
  if (rateCard.feesPerTrip > 0) {
    pushItem("taxas_contingencia", rateCard.feesLabel || "Taxas de acesso / manutenção / seguros", 1, "viagem", rateCard.feesPerTrip);
  }

  const subtotal = items.reduce((sum, it) => sum + it.plannedBrl, 0);
  const pct = rateCard.contingencyPct !== undefined ? Number(rateCard.contingencyPct) : 0.10;
  if (pct > 0 && subtotal > 0) {
    const cont = Math.round(subtotal * pct);
    if (cont > 0) {
      items.push({
        category: "taxas_contingencia",
        label: `Contingência (${Math.round(pct * 100)}%)`,
        qty: 1,
        unit: "reserva",
        unitBrl: cont,
        plannedBrl: cont,
        grantId,
        bucket: "campo",
      });
    }
  }

  return items;
}

/**
 * Pontua um sítio candidato (0–100) em 6 eixos transparentes para priorização de lacunas:
 * - Novidade espacial (+30)
 * - Interflúvio biogeográfico não amostrado (+20)
 * - Habitat subamostrado (+15)
 * - Alvo científico / localidade-tipo (+15)
 * - Viabilidade de fomento / custo (+10)
 * - Prontidão de licenciamento e logística (+10)
 *
 * @param {object} site Objeto do sítio candidato.
 * @param {object} [ctx] Contexto opcional (`dGapKm`, `sampledPoints`, `collections`, `sampledInterfluves`, `interfluveCounts`, `sampledHabitats`, `activeGrantIds`, `permits`, `estCostBrl`).
 * @returns {{ total: number, breakdown: Record<string, { score: number, max: number, reason: string }> }}
 */
export function scoreCandidateSite(site, ctx = {}) {
  const s = site || {};
  const c = ctx || {};

  // 1. Novidade espacial (0–30)
  let spatialScore = 15;
  let spatialReason = "Sem referência espacial informada (nota neutra)";
  const lat = toNumberCoord(s.lat);
  const lon = toNumberCoord(s.lon);

  if (Number.isFinite(c.dGapKm)) {
    const km = Math.max(0, c.dGapKm);
    spatialScore = Math.round(30 * Math.min(km, 500) / 500);
    spatialReason = `A ${Math.round(km)} km da área amostrada mais próxima`;
  } else if (Number.isFinite(lat) && Number.isFinite(lon)) {
    const pts = [];
    if (Array.isArray(c.sampledPoints)) {
      c.sampledPoints.forEach(p => {
        const la = Array.isArray(p) ? toNumberCoord(p[0]) : toNumberCoord(p?.lat);
        const lo = Array.isArray(p) ? toNumberCoord(p[1]) : toNumberCoord(p?.lon);
        if (Number.isFinite(la) && Number.isFinite(lo)) pts.push([la, lo]);
      });
    } else if (Array.isArray(c.collections)) {
      c.collections.forEach(col => {
        const la = toNumberCoord(col?.lat);
        const lo = toNumberCoord(col?.lon);
        if (Number.isFinite(la) && Number.isFinite(lo)) pts.push([la, lo]);
      });
    }
    if (pts.length > 0) {
      let minKm = Infinity;
      for (const [la, lo] of pts) {
        const d = haversineKm(lat, lon, la, lo);
        if (d < minKm) minKm = d;
      }
      spatialScore = Math.round(30 * Math.min(minKm, 500) / 500);
      spatialReason = `A ${Math.round(minKm)} km da coleta mais próxima`;
    } else if (Array.isArray(c.sampledPoints) || Array.isArray(c.collections)) {
      spatialScore = 30;
      spatialReason = "Nenhuma coleta georreferenciada ainda — máxima novidade espacial";
    }
  }

  // 2. Interflúvio biogeográfico não amostrado (0–20)
  const sampledInterfluves = toSet(c.sampledInterfluves);
  const interfluveObj = BIOGEOG_INTERFLUVES.find(b => b.id === s.biogeog);
  let interfluveScore = 0;
  let interfluveReason = "Interflúvio não informado";
  if (s.biogeog && s.biogeog !== "fora_amazonia") {
    const nome = interfluveObj ? interfluveObj.shortLabel : s.biogeog;
    if (!sampledInterfluves.has(s.biogeog)) {
      interfluveScore = 20;
      interfluveReason = `Interflúvio ${nome} ainda sem amostragem`;
    } else {
      const count = Number(c.interfluveCounts?.[s.biogeog]);
      if (Number.isFinite(count) && count > 0 && count <= 2) {
        interfluveScore = 8;
        interfluveReason = `Interflúvio ${nome} pouco amostrado (${count} registro${count > 1 ? "s" : ""})`;
      } else {
        interfluveScore = 0;
        interfluveReason = `Interflúvio ${nome} já representado nas coletas`;
      }
    }
  } else if (s.biogeog === "fora_amazonia") {
    interfluveScore = 0;
    interfluveReason = "Fora dos 8 interflúvios amazônicos";
  }

  // 3. Habitat subamostrado (0–15)
  const habitats = Array.isArray(s.habitats) ? s.habitats : [];
  const hasSampledHabCtx = c.sampledHabitats !== undefined && c.sampledHabitats !== null;
  const sampledHabitats = toSet(c.sampledHabitats);
  let habitatScore = 0;
  let habitatReason = "Habitats não especificados";
  if (habitats.length > 0) {
    const rarePresent = habitats.filter(h => RARE_HABITATS.has(h));
    if (hasSampledHabCtx) {
      const unsampled = habitats.filter(h => !sampledHabitats.has(h));
      const unsampledRare = unsampled.filter(h => RARE_HABITATS.has(h));
      if (unsampled.length >= 2 || unsampledRare.length >= 1) {
        habitatScore = 15;
        habitatReason = `Cobre habitat(s) sem amostra (${unsampled.join(", ")})`;
      } else if (unsampled.length === 1) {
        habitatScore = 10;
        habitatReason = `Cobre habitat ainda não amostrado (${unsampled[0]})`;
      } else if (rarePresent.length > 0) {
        habitatScore = 4;
        habitatReason = `Inclui habitat prioritário (${rarePresent.join(", ")}), já com registros iniciais`;
      } else {
        habitatScore = 0;
        habitatReason = "Habitats já representados nas coletas";
      }
    } else if (rarePresent.length >= 2) {
      habitatScore = 15;
      habitatReason = `Combina múltiplos habitats subamostrados (${rarePresent.join(", ")})`;
    } else if (rarePresent.length === 1) {
      habitatScore = 10;
      habitatReason = `Inclui habitat prioritário (${rarePresent[0]})`;
    } else {
      habitatScore = 3;
      habitatReason = "Habitats predominantes (terra firme / baixio)";
    }
  }

  // 4. Alvo científico (0–15)
  const hv = String(s.highValueNote || "").trim();
  let scientificScore = 0;
  let scientificReason = "Sem alvo taxonômico/ecológico específico anotado";
  if (s.scientificTarget === true) {
    scientificScore = 15;
    scientificReason = hv || "Marcado como alvo científico prioritário";
  } else if (hv) {
    const isTopTarget = /tipo|topot[ií]p|araracuarensis|fulgoromorphila|sobolifera|cicadidae|subterr[aâ]n|endemismo|bandeira|n[uú]cleo/i.test(hv);
    if (isTopTarget) {
      scientificScore = 15;
      scientificReason = "Alvo científico de alta prioridade (localidade-tipo / foco taxonômico)";
    } else if (hv.length >= 20) {
      scientificScore = 12;
      scientificReason = "Justificativa científica relevante registrada no dossiê";
    } else {
      scientificScore = 8;
      scientificReason = "Nota científica registrada";
    }
  }

  // 5. Viabilidade financeira / fomento (0–10)
  const activeGrants = c.activeGrantIds !== undefined ? toSet(c.activeGrantIds) : ACTIVE_DEFAULT_GRANTS;
  const siteGrant = s.defaultGrant || s.rateCard?.defaultGrant || "";
  const hasActiveGrant = s.funded === true || (Boolean(siteGrant) && activeGrants.has(siteGrant));
  let estBrl = Number.isFinite(c.estCostBrl) ? c.estCostBrl : null;
  if (estBrl === null && s.rateCard) {
    const budget = buildBudgetFromRateCard(s.rateCard, s.rateCard.defaultDays || 4, s.rateCard.defaultTeam || 2, siteGrant);
    estBrl = budget.reduce((sum, it) => sum + it.plannedBrl, 0);
  }
  let feasibilityScore = 5;
  let feasibilityReason = "Custo ainda não estimado";
  if (hasActiveGrant) {
    feasibilityScore = 10;
    feasibilityReason = `Fomento ativo associado (${siteGrant || "projeto financiado"})`;
  } else if (estBrl !== null) {
    if (estBrl <= 2500) {
      feasibilityScore = 10;
      feasibilityReason = `Custo estimado baixo (R$ ${estBrl.toLocaleString("pt-BR")} ≤ R$ 2.500)`;
    } else if (estBrl <= 6000) {
      feasibilityScore = 6;
      feasibilityReason = `Custo estimado moderado (R$ ${estBrl.toLocaleString("pt-BR")})`;
    } else if (estBrl <= 12000) {
      feasibilityScore = 3;
      feasibilityReason = `Custo estimado alto (R$ ${estBrl.toLocaleString("pt-BR")})`;
    } else {
      feasibilityScore = 1;
      feasibilityReason = `Expedição de alto custo (R$ ${estBrl.toLocaleString("pt-BR")}) — requer edital`;
    }
  }

  // 6. Prontidão de licenciamento e logística (0–10)
  const playbook = PERMIT_PLAYBOOKS[s.jurisdiction];
  const leadDays = playbook ? playbook.leadDays : 30;
  const permits = Array.isArray(c.permits) ? c.permits : [];
  const hasOpenSitePermit = permits.some(p =>
    p && p.status === "aprovada" && matchesSitePermit(p, s),
  );
  let readinessScore = 5;
  let readinessReason = "Prazo padrão de licenciamento";
  if (s.stage === "acesso_aberto" || s.stage === "agendada" || hasOpenSitePermit) {
    readinessScore = 10;
    readinessReason = "Acesso/licença já aprovado para o sítio";
  } else if (s.stage === "licenca_pedida") {
    readinessScore = 8;
    readinessReason = "Licença já protocolada e em análise";
  } else if (leadDays <= 30) {
    readinessScore = 10;
    readinessReason = `Licenciamento ágil (≤ ${leadDays} dias — ${playbook ? playbook.label.split(" (")[0] : "local"})`;
  } else if (leadDays <= 70) {
    readinessScore = 5;
    readinessReason = `Licenciamento intermediário (${leadDays} dias — SISBIO UC Federal)`;
  } else if (siteGrant === "tsiino_hiwiida") {
    readinessScore = 6;
    readinessReason = "Guarda-chuva institucional (Tsiino Hiwiida / FUNAI)";
  } else {
    readinessScore = 2;
    readinessReason = `Licenciamento longo (${leadDays}+ dias — ${playbook ? playbook.label.split(" (")[0] : "complexo"})`;
  }

  const breakdown = {
    spatial: { score: spatialScore, max: 30, reason: spatialReason },
    interfluve: { score: interfluveScore, max: 20, reason: interfluveReason },
    habitat: { score: habitatScore, max: 15, reason: habitatReason },
    scientific: { score: scientificScore, max: 15, reason: scientificReason },
    feasibility: { score: feasibilityScore, max: 10, reason: feasibilityReason },
    readiness: { score: readinessScore, max: 10, reason: readinessReason },
  };
  const total = spatialScore + interfluveScore + habitatScore + scientificScore + feasibilityScore + readinessScore;
  return { total, breakdown };
}

/* ---- Helpers internos para evaluateSiteMonth ---- */

function matchesSitePermit(permit, site) {
  if (!permit || !site) return false;
  if (site.id && Array.isArray(permit.siteIds) && permit.siteIds.includes(site.id)) return true;
  if (site.templateKey && Array.isArray(permit.siteTemplateKeys) && permit.siteTemplateKeys.includes(site.templateKey)) return true;
  return false;
}

function permitCoversMonth(permit, monthStartISO, monthEndISO) {
  if (!permit || permit.status !== "aprovada") return false;
  if (permit.validFrom) {
    const vf = String(permit.validFrom).trim().slice(0, 10);
    if (vf && vf > monthEndISO) return false;
  }
  if (permit.validTo) {
    const vt = String(permit.validTo).trim().slice(0, 10);
    if (vt && vt < monthStartISO) return false;
  }
  return true;
}

function lookupBusyMonth(busyMonths, ym, month) {
  if (!busyMonths) return null;
  if (busyMonths instanceof Map) {
    if (busyMonths.has(ym)) return String(busyMonths.get(ym) || "Agenda ocupada");
    return null;
  }
  if (busyMonths instanceof Set) {
    if (busyMonths.has(ym) || busyMonths.has(month)) return "Agenda acadêmica ocupada";
    return null;
  }
  if (Array.isArray(busyMonths)) {
    for (const item of busyMonths) {
      if (item === ym || item === month) return "Agenda acadêmica ocupada";
      if (item && typeof item === "object") {
        const key = item.ym || (item.year && item.month ? `${item.year}-${String(item.month).padStart(2, "0")}` : "");
        if (key === ym) return item.label || item.reason || "Agenda acadêmica ocupada";
      }
    }
    return null;
  }
  if (typeof busyMonths === "object") {
    const val = busyMonths[ym];
    if (val) return typeof val === "string" ? val : "Agenda acadêmica ocupada";
  }
  return null;
}

/**
 * Avalia a viabilidade de expedição em um sítio para um mês específico, cruzando:
 * 1. Bloqueios de agenda acadêmica (`busyMonths`: qualificação, disciplinas, estágio UCPH).
 * 2. Bloqueios físicos/hidrológicos do sítio (`site.blockedMonths`: cheia total / ramal intransitável).
 * 3. Sazonalidade de frutificação (`site.wetMonths`, padrão nov–jun da Amazônia Central).
 * 4. Cobertura e prazos de licenciamento (`permits` + `PERMIT_PLAYBOOKS[site.jurisdiction].leadDays`).
 *
 * @param {object} site Sítio avaliado.
 * @param {number} year Ano (4 dígitos).
 * @param {number} month Mês (1–12).
 * @param {Array<object>} [permits] Lista `state.permits`.
 * @param {Set|Array|Map|Record<string, string>} [busyMonths] Meses bloqueados (`"YYYY-MM"`).
 * @param {string} [todayISO] Data de referência opcional (YYYY-MM-DD) para testes determinísticos.
 * @returns {{ code: "go"|"pedir"|"parcial"|"bloqueado", label: string, detail: string, deadlineISO?: string }}
 */
export function evaluateSiteMonth(site, year, month, permits = [], busyMonths = null, todayISO) {
  const s = site || {};
  const y = Number(year);
  const m = Number(month);
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) {
    return { code: "bloqueado", label: "Inválido", detail: "Ano ou mês inválido." };
  }

  const ym = `${y}-${String(m).padStart(2, "0")}`;
  const monthStartISO = `${ym}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const monthEndISO = `${ym}-${String(lastDay).padStart(2, "0")}`;

  // 1. Bloqueio de agenda acadêmica (UCPH, qualificação, disciplinas, congressos)
  const busyReason = lookupBusyMonth(busyMonths, ym, m);
  if (busyReason) {
    return {
      code: "bloqueado",
      label: "Bloqueado",
      detail: `Agenda ocupada: ${busyReason}`,
    };
  }

  // 2. Bloqueio físico/hidrológico do sítio (cheia severa de várzea/igapó ou atoleiro de ramal)
  const blockedMonths = Array.isArray(s.blockedMonths) ? s.blockedMonths.map(Number) : [];
  if (blockedMonths.includes(m)) {
    return {
      code: "bloqueado",
      label: "Bloqueado",
      detail: "Acesso restrito ou piso alagado neste mês (cheia / ramal).",
    };
  }

  // 3. Sazonalidade de frutificação fúngica
  const wetMonths = Array.isArray(s.wetMonths) && s.wetMonths.length
    ? s.wetMonths.map(Number)
    : [11, 12, 1, 2, 3, 4, 5, 6];
  const isWet = wetMonths.includes(m);

  // 4. Avaliação de licenças vigentes e prazos ("Pedir até")
  const list = Array.isArray(permits) ? permits.filter(Boolean) : [];
  const playbook = PERMIT_PLAYBOOKS[s.jurisdiction];
  const jurisdictionShort = JURISDICTIONS.find(j => j.id === s.jurisdiction)?.shortLabel || "Licença";
  const sitePermits = list.filter(p => matchesSitePermit(p, s));
  const isBrazilSite = s.jurisdiction !== "exterior";

  // Licenças guarda-chuva nacionais que bloqueiam ida a campo (ex.: SISBIO; SisGen PG não bloqueia entrada física)
  const umbrellaFieldPermits = isBrazilSite
    ? list.filter(p => p.allBrazil === true && p.type !== "sisgen_acesso" && p.type !== "sisgen_remessa")
    : [];

  const sitePermitCovered = sitePermits.some(p => permitCoversMonth(p, monthStartISO, monthEndISO))
    || (sitePermits.length === 0 && s.stage === "acesso_aberto");
  const umbrellaRequired = umbrellaFieldPermits.length > 0;
  const umbrellaCovered = !umbrellaRequired
    || umbrellaFieldPermits.some(p => permitCoversMonth(p, monthStartISO, monthEndISO));

  const sitePermitPending = sitePermits.some(p => p.status === "solicitada" || p.status === "renovacao");
  const umbrellaPending = umbrellaFieldPermits.some(p => p.status === "solicitada" || p.status === "renovacao");

  // Tudo liberado em termos de licença
  if (sitePermitCovered && umbrellaCovered) {
    if (isWet) {
      return {
        code: "go",
        label: "Janela aberta",
        detail: "Estação chuvosa favorável · acesso e licenças vigentes.",
      };
    }
    return {
      code: "parcial",
      label: "Estação seca",
      detail: "Fora da estação chuvosa (menor frutificação fúngica) · licenças vigentes.",
    };
  }

  // Falta licença local e/ou guarda-chuva SISBIO → calcular prazo-limite mais restritivo
  const missingLocal = !sitePermitCovered;
  const missingUmbrella = !umbrellaCovered;
  const localLead = sitePermits.find(p => Number(p.leadDays) > 0)?.leadDays
    ?? (playbook ? playbook.leadDays : 30);
  const umbrellaLead = umbrellaFieldPermits.find(p => Number(p.leadDays) > 0)?.leadDays ?? 65;

  let leadDays = 30;
  let whatMissing = jurisdictionShort;
  if (missingLocal && missingUmbrella) {
    leadDays = Math.max(localLead, umbrellaLead);
    whatMissing = umbrellaLead > localLead ? `SISBIO + ${jurisdictionShort}` : `${jurisdictionShort} + SISBIO`;
  } else if (missingUmbrella) {
    leadDays = umbrellaLead;
    whatMissing = "SISBIO";
  } else {
    leadDays = localLead;
    whatMissing = jurisdictionShort;
  }

  const dl = calcLeadDeadline(monthStartISO, leadDays, todayISO);
  const alreadyRequested = (missingLocal ? sitePermitPending : true) && (missingUmbrella ? umbrellaPending : true);

  if (dl.overdue) {
    if (alreadyRequested) {
      return {
        code: "parcial",
        label: "Aguardando licença",
        detail: `Licença (${whatMissing}) já solicitada — aguardar aprovação antes da saída.${isWet ? "" : " Estação seca."}`,
        deadlineISO: dl.deadlineISO,
      };
    }
    return {
      code: "bloqueado",
      label: "Prazo vencido",
      detail: `Prazo para pedir ${whatMissing} (${leadDays}d antes) venceu em ${formatBRDate(dl.deadlineISO)}.`,
      deadlineISO: dl.deadlineISO,
    };
  }

  if (isWet) {
    return {
      code: "pedir",
      label: "Pedir licença",
      detail: `Estação chuvosa · ${alreadyRequested ? "acompanhar" : "pedir"} ${whatMissing} até ${formatBRDate(dl.deadlineISO)} (${leadDays}d antes).`,
      deadlineISO: dl.deadlineISO,
    };
  }

  return {
    code: "parcial",
    label: "Estação seca",
    detail: `Fora da estação chuvosa (menor frutificação) · ${alreadyRequested ? "acompanhar" : "pedir"} ${whatMissing} até ${formatBRDate(dl.deadlineISO)}.`,
    deadlineISO: dl.deadlineISO,
  };
}
