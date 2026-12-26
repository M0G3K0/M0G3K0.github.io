export interface Work {
  type: 'illust' | 'movie';
  caption: string;
  /** illust のみ: 画像パス */
  image?: string;
  /** illust のみ: 画像の alt */
  alt?: string;
  /** movie のみ: YouTube の動画 ID */
  youtubeId?: string;
}

export const WORKS: Work[] = [
  { type: 'illust', image: 'img/rin01.jpg', alt: 'hosizora rin', caption: '私服　凛ちゃん' },
  { type: 'illust', image: 'img/mizuki01.jpg', alt: 'akiyama mizuki', caption: 'にゃんこ瑞希(2022/02/22)' },
  { type: 'illust', image: 'img/rei01.jpg', alt: 'ayanami rei', caption: 'あやなみ詰め' },
  { type: 'illust', image: 'img/napoli02.jpg', alt: 'napolimen', caption: 'ナポ男' },
  { type: 'illust', image: 'img/kaworu01.jpg', alt: 'nagisa kaworu', caption: 'カヲルくん' },
  { type: 'movie', youtubeId: 'vnPYA9OejwE', caption: 'ナポリの男たち5周年' },
  { type: 'illust', image: 'img/nico.jpg', alt: 'yazawa nico', caption: '七福神編　にこちゃん' },
  { type: 'illust', image: 'img/SP.jpg', alt: 'Stan and kyle', caption: 'Stan & Kyle' },
  { type: 'illust', image: 'img/200_voting.jpg', alt: 'ninki tohyo', caption: '悪事厳禁ちゃん　他' },
  { type: 'movie', youtubeId: '3cB3e12_n1o', caption: '外資系アニバ合作' },
  { type: 'illust', image: 'img/rantan.jpg', alt: 'rantan', caption: '🎃Youtube20万users' },
  { type: 'illust', image: 'img/minecraft01.jpg', alt: 'minecraft', caption: 'ナポ男のマイクラ' },
  { type: 'movie', youtubeId: 'q9XqaENFPHQ', caption: 'ボクキミ' },
];
