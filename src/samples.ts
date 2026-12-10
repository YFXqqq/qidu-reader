import type { Book } from './types';

const paragraphs = [
  '到达小镇时，天还没有完全亮。青石板上留着昨夜的雨，街角的面包铺刚刚点亮第一盏灯。我把行李放在脚边，忽然觉得，赶了那么久的路，原来只是为了听一听清晨。',
  '这里的人习惯把时间说得很慢。他们不说五分钟后见，而说等这壶水开了，或者等那片云走过屋顶。我最初觉得有趣，后来才懂得，那是另一种认真生活的方法。',
  '窗边有一把旧藤椅，椅背被许多个午后磨得光亮。坐下时，院子里的桂花正落在膝头。远处有人推开木门，铰链轻轻响了一声，像翻过一页已经读过很多次的书。',
  '“不急，”店主说，“风还没有来。”她把一只白瓷杯放到桌上，又转身去照看炉上的水。我望向窗外，看见一只雀鸟在屋檐下停住，仿佛也在等待这句话说完。',
  '我们说起那些没有写完的信，说起一条不知通向哪里的山路。话语停下来的时候，沉默并不令人难堪。杯子里有茶，窗外有树，彼此都允许对方安静一会儿。',
  '傍晚的颜色从远山一点点漫下来，先染过河面，再落到石桥上。归家的人提着菜，孩子抱着一只比自己还大的纸风车，走过巷口时，笑声在墙壁之间回旋。',
  '我想起出发以前，总觉得日子需要被安排得很满，每一段空白都像一种浪费。可此刻，什么也没有发生的这一分钟，却比许多忙碌的日子都更接近我想要的生活。',
  '夜里，我在小小的桌前摊开笔记本。纸张轻微的纹路像一片尚未有人走过的田野。我只写下一行字：今天，没有错过晚风。然后合上本子，任由灯光安静地亮着。',
  '第二天早上，河面升起薄薄的雾，摆渡人已经解开了绳索。他问我要去哪里。我说还没有想好。他笑了，指了指对岸：“那就先去有阳光的地方。”',
  '一段路走到了尽头，总还会有另一段路在等候。重要的或许不是比别人更早抵达，而是在回望的时候，还能认出沿途那些花开过的地方。',
];

export function sampleBooks(): Book[] {
  const samples = [
    { title: '山海之间', format: 'EPUB' as const, titles: ['第一章 风从山间来', '第二章 时间的另一种刻度', '第三章 与晚风相遇', '第四章 去有阳光的地方'] },
    { title: '长街的风', format: 'TXT' as const, titles: ['第一章 清晨的长街', '第二章 门前有棵树', '第三章 一封没有寄出的信', '第四章 灯火归人'] },
    { title: '当星光落进庭院', format: 'EPUB' as const, titles: ['第一章 月色的来信', '第二章 散步到星河', '第三章 在夜里种一朵花', '第四章 天亮以前'] },
    { title: '雨落在旧书店', format: 'TXT' as const, titles: ['第一章 避雨的人', '第二章 书页里的夏天', '第三章 重逢的天气', '第四章 放晴以后'] },
    { title: '漫游手记', format: 'MD' as const, titles: ['在路上', '一座小镇的早晨', '山中的留白', '把风景带回生活'] },
  ];
  return samples.map((sample, index) => {
    const chapters = sample.titles.map((title, chapterIndex) => {
      const body = Array.from({ length: 22 }, (_, n) => paragraphs[(n + chapterIndex * 3 + index) % paragraphs.length]);
      return {
        id: `sample-${index}-${chapterIndex}`,
        title,
        html: `<h2>${title}</h2>${body.map(text => `<p>${text}</p>`).join('')}`,
        chars: body.join('').length,
      };
    });
    return {
      id: `sample-${index}`, title: sample.title, author: '栖读原创示例', format: sample.format,
      cover: index, chapters, chars: chapters.reduce((sum, chapter) => sum + chapter.chars, 0),
      addedAt: Date.now() - index * 1000, hash: `sample-${index}`, sourceName: '内置排版体验内容', demo: true,
    };
  });
}
