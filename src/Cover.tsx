import type { Book } from './types';

export function Cover({ book, className = '' }: { book: Book; className?: string }) {
  if (book.coverUrl) return <div className={`book-cover image-cover ${className}`}><img src={book.coverUrl} alt={`${book.title}的封面`} /></div>;
  const style = book.cover % 5;
  return <div className={`book-cover cover-${style} ${className}`} aria-label={`${book.title}的封面`}>
    <div className="cover-spine" />
    <span className="cover-edition">QIDU COLLECTION</span>
    <div className="cover-title">{book.title}</div>
    <span className="cover-author">{book.demo ? '栖 读 · 故 事 集' : book.author}</span>
    <svg className="cover-illustration" viewBox="0 0 200 210" fill="none" aria-hidden="true">
      {style === 0 && <><circle cx="145" cy="60" r="24" fill="#d2b77a"/><path d="M-25 166L57 59l64 82 33-46 79 96v44H-25z" fill="#8f9b83"/><path d="M-10 175L65 111l49 47 35-24 74 74v28H-10z" fill="#5a7567"/><path d="M-20 205l79-45 51 35 63-36 50 44v38H-20z" fill="#345449"/><path d="M-20 204q90-13 118 10t125-2" stroke="#d9d3b4" strokeWidth="1.5"/></>}
      {style === 1 && <><circle cx="103" cy="74" r="52" stroke="#e0ac7e" opacity=".6"/><path d="M57 210V94a46 46 0 0 1 92 0v116" fill="#dfb18b"/><path d="M77 210V96a26 26 0 0 1 52 0v114" fill="#814d3c"/><path d="M-10 205q63-39 114-9t112-13v45H-10" fill="#ad7051"/><path d="M-20 217q87-34 140-8t109-10" stroke="#efd3a8" strokeWidth="2"/></>}
      {style === 2 && <><circle cx="134" cy="64" r="31" fill="#dfc99c"/><circle cx="145" cy="52" r="29" fill="#293d48"/>{[[33,43],[65,91],[174,103],[28,139],[97,25],[160,18],[116,136]].map(([x,y],i)=><path key={i} d={`M${x-3} ${y}h6m-3-3v6`} stroke="#dfc99c" strokeWidth="1"/>)}<path d="M10 210v-53h31v53m12 0v-78h41v78m18 0v-63h37v63m13 0v-90h30v90" stroke="#8eaaa6"/><path d="M0 191q61-15 109 0t91-7v40H0" fill="#57716f"/><path d="M0 211q54-17 105-3t95-3" stroke="#c4baa0"/></>}
      {style === 3 && <><path d="M35 199V67h130v132" fill="#d6c9a7"/><path d="M48 186V82h104v104" stroke="#54614e" strokeWidth="2"/><path d="M100 82v103M48 134h104" stroke="#54614e" strokeWidth="2"/><path d="M14 210l8-71m-2 12q-25-16-12-32 19 4 12 32m-3 19q30-28 32-5-18 15-32 5" stroke="#56654c" strokeWidth="2" fill="#839073"/>{[28,62,89,129,172].map((x,i)=><path key={x} d={`M${x} ${i%2*13+12}l-6 18m15 6-5 13`} stroke="#b3a987" strokeWidth="1.2"/>)}<path d="M28 199h145v9H28" fill="#69715b"/></>}
      {style === 4 && <><circle cx="147" cy="65" r="28" fill="#e5c17c"/><path d="M-10 150q45-48 85-11t137-16v100H-10" fill="#d4aa68"/><path d="M-10 183q65-49 110-14t112-9v65H-10" fill="#9c9e73"/><path d="M-5 217q46-58 115-33t106-8v50H-5" fill="#637d66"/><path d="M46 215q80-26 46-52t34-38" stroke="#f3e5bb" strokeWidth="5"/></>}
    </svg>
    <span className="cover-imprint">{book.demo ? '栖 读 原 创' : '我 的 藏 书'}</span>
  </div>;
}

export function StillLife() {
  return <svg className="still-life" viewBox="0 0 360 250" fill="none" aria-hidden="true">
    <ellipse cx="193" cy="220" rx="143" ry="15" fill="#d6c8b2" opacity=".4"/>
    <circle cx="223" cy="102" r="88" fill="#ded5c2" opacity=".55"/>
    <path d="M255 209c-16-47-4-92 27-137" stroke="#7b8062" strokeWidth="2"/>
    <path d="M266 144q-27-33-11-52 22 8 11 52m8-27q32-2 32-29-24-8-32 29m-13 57q-32-17-25-39 25-1 25 39m-4 16q27-6 35-29-24-9-35 29m26-116q-5-31 13-42 12 23-13 42" fill="#93997a"/>
    <path d="M241 174h46l-9 43h-28z" fill="#b28b68"/><ellipse cx="264" cy="174" rx="23" ry="4" fill="#927250"/>
    <g transform="rotate(-8 144 164)"><rect x="59" y="165" width="165" height="36" rx="3" fill="#8c6348"/><path d="M70 171h149v23H70" fill="#eee2c9"/><path d="M78 178h136m-136 7h136m-136 5h136" stroke="#cdbd9e"/><rect x="56" y="163" width="170" height="7" rx="2" fill="#9e7856"/><rect x="56" y="194" width="170" height="7" rx="2" fill="#9e7856"/></g>
    <g transform="rotate(9 148 140)"><rect x="70" y="128" width="152" height="36" rx="2" fill="#6d7b65"/><path d="M80 135h134v21H80" fill="#f1e7d1"/><path d="M87 141h121m-121 6h121m-121 5h121" stroke="#d7c8a9"/><rect x="68" y="126" width="158" height="8" rx="2" fill="#7b886c"/><rect x="68" y="156" width="158" height="6" rx="2" fill="#7b886c"/><path d="M176 158v30l9-6 8 6v-30" fill="#b07850"/></g>
    <path d="M127 86c-4-8 9-12 5-22m16 24c-6-10 10-15 5-27" stroke="#b0a18a" strokeWidth="2" strokeLinecap="round" opacity=".7"/>
    <ellipse cx="144" cy="120" rx="38" ry="7" fill="#b59a7c"/>
    <path d="M118 95h50l-4 24q-20 12-42 0z" fill="#e7dbc1"/><path d="M168 100h7c15 0 8 16-10 14" stroke="#d6c4a4" strokeWidth="6"/>
    <ellipse cx="143" cy="95" rx="25" ry="5" fill="#c5b292"/><ellipse cx="143" cy="96" rx="21" ry="3" fill="#76513a"/>
  </svg>;
}
