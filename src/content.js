export const moods = [
  { emoji: "😞", label: "Bem difícil" },
  { emoji: "😕", label: "Baixo" },
  { emoji: "😌", label: "Mais ou menos" },
  { emoji: "🙂", label: "Bem" },
  { emoji: "😊", label: "Muito bem" },
];

export const lights = {
  open: { label: "Aberto(a)" },
  maybe: { label: "Depende" },
  space: { label: "Preciso de espaço" },
};

export const needs = {
  carinho: "Carinho", colo: "Colo", conversa: "Conversa", silencio: "Silêncio",
  companhia: "Companhia", sair: "Sair", casa: "Ficar em casa", massagem: "Massagem",
  romance: "Romance", intimidade: "Intimidade",
};

export const signals = {
  hug: { emoji: "🫂", label: "Me abraça" },
  call: { emoji: "☎️", label: "Me liga" },
  thinking: { emoji: "💭", label: "Pensando em você" },
  talk: { emoji: "💬", label: "Preciso conversar" },
  come: { emoji: "🤍", label: "Vem aqui" },
};

export const pauseNotes = [
  "Te amo. Hoje só preciso de um dia mais quieto. 🤍",
  "Vou tirar um tempinho pra mim. Estamos bem. 💛",
  "Hoje quero desacelerar. Um carinho de longe. 🌿",
];

export const weekdays = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

export const prefs = {
  daily: "Check-in diário",
  summary: "Resumo da noite",
  date: "Date da semana",
  question: "Pergunta da semana",
  anniversary: "Aniversário de namoro",
  signal: "Sinais rápidos",
};

export const questions = [
  "Qual pequeno momento nosso você guardou dessa semana?",
  "Que detalhe do seu dia você queria dividir comigo?",
  "Onde você gostaria de ir comigo sem precisar fazer planos?",
  "O que eu fiz recentemente que te fez sentir cuidado(a)?",
  "Qual programa simples da nossa rotina você repetiria sempre?",
  "Como posso deixar um dia corrido um pouquinho mais leve pra você?",
  "O que a gente podia experimentar junto pela primeira vez?",
];

export const dateIdeas = {
  casa: { label: "Em casa", ideas: ["Fazer um lanche juntos e escolher uma música cada um.", "Deixar um filme escolhido e separar o sofá com uma manta."] },
  rua: { label: "Sair", ideas: ["Dar uma volta e parar num lugar novo para tomar um café.", "Caminhar num parque no fim da tarde."] },
  barato: { label: "Barato", ideas: ["Montar um piquenique com o que já tem em casa.", "Trocar três fotos do dia e contar a história de cada uma."] },
  tempo: { label: "Com mais tempo", ideas: ["Cozinhar juntos uma receita que nenhum dos dois fez.", "Separar uma tarde pra visitar um bairro novo sem roteiro."] },
};

export const blankCheckin = () => ({
  mood: null, energy: 5, social: 5, light: null, needs: [],
  share_state: false, note: "", share_note: false, paused: false,
});

export const zone = "America/Sao_Paulo";
const isoDate = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
export const today = () => isoDate.format(new Date());
export const dateAt = (day) => new Date(day + "T12:00:00Z");
export function datePlus(day, offset) {
  const date = dateAt(day);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
export function displayDay(day, options) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", ...options }).format(dateAt(day));
}
export function displayTime(timestamp) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: zone, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
  }).format(new Date(timestamp));
}
