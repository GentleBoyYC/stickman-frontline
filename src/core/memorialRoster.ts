export interface MemorialEntry {
  name: string;
  birthDate: string; // YYYY.MM.DD
  deathDate: string; // unified campaign battle date: 2026.12.19
}

/**
 * 40 pre-generated fallen soldier memorial entries (Battlefield 1 prologue style).
 * Every soldier shares the same battle death date (2026.12.19), with distinct birth dates
 * placing every fallen soldier's exact age between 18 and 45.
 */
export const PREGENERATED_MEMORIAL_ROSTER: readonly MemorialEntry[] = [
  { name: '陈明轩', birthDate: '2007.03.18', deathDate: '2026.12.19' }, // 19
  { name: '林志远', birthDate: '2001.11.04', deathDate: '2026.12.19' }, // 25
  { name: '周建国', birthDate: '1983.06.29', deathDate: '2026.12.19' }, // 43
  { name: '王海峰', birthDate: '1994.02.14', deathDate: '2026.12.19' }, // 32
  { name: '赵子涵', birthDate: '2005.09.22', deathDate: '2026.12.19' }, // 21
  { name: '刘文博', birthDate: '1998.04.09', deathDate: '2026.12.19' }, // 28
  { name: '张家豪', birthDate: '2006.12.01', deathDate: '2026.12.19' }, // 20
  { name: '孙晓东', birthDate: '1988.08.17', deathDate: '2026.12.19' }, // 38
  { name: '李成龙', birthDate: '1992.01.25', deathDate: '2026.12.19' }, // 34
  { name: '吴宇航', birthDate: '2004.07.06', deathDate: '2026.12.19' }, // 22
  { name: '郑国强', birthDate: '1981.05.13', deathDate: '2026.12.19' }, // 45
  { name: '黄俊杰', birthDate: '1999.10.30', deathDate: '2026.12.19' }, // 27
  { name: '徐浩然', birthDate: '2003.02.27', deathDate: '2026.12.19' }, // 23
  { name: '马振华', birthDate: '1986.11.19', deathDate: '2026.12.19' }, // 40
  { name: '朱天宇', birthDate: '2002.08.08', deathDate: '2026.12.19' }, // 24
  { name: '胡德明', birthDate: '1985.03.11', deathDate: '2026.12.19' }, // 41
  { name: '郭子轩', birthDate: '2007.06.15', deathDate: '2026.12.19' }, // 19
  { name: '何永辉', birthDate: '1990.12.23', deathDate: '2026.12.19' }, // 35
  { name: '高志鹏', birthDate: '1996.09.02', deathDate: '2026.12.19' }, // 30
  { name: '罗俊驰', birthDate: '2000.05.26', deathDate: '2026.12.19' }, // 26
  { name: '梁伟业', birthDate: '1989.01.14', deathDate: '2026.12.19' }, // 37
  { name: '宋雨泽', birthDate: '2008.01.09', deathDate: '2026.12.19' }, // 18
  { name: '谢明凯', birthDate: '1995.07.31', deathDate: '2026.12.19' }, // 31
  { name: '韩书豪', birthDate: '1997.03.05', deathDate: '2026.12.19' }, // 29
  { name: '唐卫东', birthDate: '1982.10.12', deathDate: '2026.12.19' }, // 44
  { name: '冯启明', birthDate: '2001.06.03', deathDate: '2026.12.19' }, // 25
  { name: '曹景然', birthDate: '2005.04.21', deathDate: '2026.12.19' }, // 21
  { name: '彭立新', birthDate: '1987.09.16', deathDate: '2026.12.19' }, // 39
  { name: '曾博涛', birthDate: '1993.11.28', deathDate: '2026.12.19' }, // 33
  { name: '肖文斌', birthDate: '1991.02.07', deathDate: '2026.12.19' }, // 35
  { name: '田嘉诚', birthDate: '2003.10.11', deathDate: '2026.12.19' }, // 23
  { name: '董世豪', birthDate: '1998.12.17', deathDate: '2026.12.19' }, // 28
  { name: '袁春雷', birthDate: '1984.04.04', deathDate: '2026.12.19' }, // 42
  { name: '潘星辰', birthDate: '2006.02.19', deathDate: '2026.12.19' }, // 20
  { name: '于向阳', birthDate: '1995.08.24', deathDate: '2026.12.19' }, // 31
  { name: '蒋明远', birthDate: '2000.11.10', deathDate: '2026.12.19' }, // 26
  { name: '蔡建平', birthDate: '1989.05.29', deathDate: '2026.12.19' }, // 37
  { name: '余航宇', birthDate: '2004.01.30', deathDate: '2026.12.19' }, // 22
  { name: '杜峰', birthDate: '1992.07.15', deathDate: '2026.12.19' }, // 34
  { name: '叶青松', birthDate: '1997.10.02', deathDate: '2026.12.19' }, // 29
];

export function computeAgeAtDate(birthDate: string, deathDate: string): number {
  const [by, bm, bd] = birthDate.split('.').map(Number);
  const [dy, dm, dd] = deathDate.split('.').map(Number);
  let age = dy - by;
  if (dm < bm || (dm === bm && dd < bd)) {
    age -= 1;
  }
  return age;
}

export function createShuffledRosterOrder(length = PREGENERATED_MEMORIAL_ROSTER.length): number[] {
  const order = Array.from({ length }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = order[i];
    order[i] = order[j];
    order[j] = tmp;
  }
  return order;
}
