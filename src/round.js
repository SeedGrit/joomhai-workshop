// ประวัติเก่าและรอบคนเดียวเก็บ winnerId/winnerName เหมือนเดิม
export function roundWinners(round) {
  return round.winners ?? [{ id: round.winnerId, name: round.winnerName }];
}

export function makeRound(roundNo, kind, prize, people) {
  const round = { roundNo, kind, prize };
  const winners = people.map(({ id, name }) => ({ id, name }));
  return winners.length === 1
    ? { ...round, winnerId: winners[0].id, winnerName: winners[0].name }
    : { ...round, winners };
}

// โค้ดโจทย์รับประวัติแบบเดิม คนละหนึ่งรายการต่อรอบที่ได้รางวัล
export function eligibilityHistory(history) {
  return history.flatMap((round) => {
    if (!round.winners) return [round];
    const { roundNo, kind, prize } = round;
    return round.winners.map(({ id, name }) => ({ roundNo, kind, prize, winnerId: id, winnerName: name }));
  });
}
