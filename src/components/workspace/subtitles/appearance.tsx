import { Check, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { type Style } from './captions';

const fonts = [
  ['现代黑体', '"PingFang SC", "Microsoft YaHei", sans-serif'],
  ['经典宋体', '"Songti SC", SimSun, serif'],
  ['手写楷体', '"Kaiti SC", KaiTi, cursive'],
  ['等宽字体', '"SFMono-Regular", Consolas, monospace'],
];
const colors = [
  ['白色', '#ffffff'], ['浅黄', '#ffdf67'], ['青绿', '#6fffd0'], ['天蓝', '#7ad7ff'], ['粉色', '#ffacc5'],
];
const positions = [['top', '顶部'], ['middle', '居中'], ['bottom', '底部']] as const;
const effects = [['none', '无动画'], ['fade', '淡入淡出'], ['pop', '弹出'], ['slide', '上滑']] as const;
export const defaults: Style = {
  font: fonts[0][1], size: 56, color: colors[0][1], animation: 'none', position: 'bottom', backdrop: false,
};

export function Appearance({ style, apply, busy }: {
  style: Style; apply: (style: Style) => void; busy: boolean;
}) {
  return (
    <fieldset disabled={busy} className="sub-card sub-style">
      <header><h2><SlidersHorizontal />字幕样式</h2>
        <button className="sub-link" onClick={() => apply(defaults)}><RotateCcw />重置</button></header>
      <label>字体
        <select value={style.font} onChange={event => apply({ ...style, font: event.target.value })}>
          {fonts.map(([label, value]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>字号
        <input type="range" min={24} max={108} step={2} value={style.size}
          onChange={event => apply({ ...style, size: event.target.valueAsNumber })} />
        <output>{style.size}</output>
      </label>
      <div className="sub-colors">字色
        {colors.map(([name, color]) => <button key={color} style={{ backgroundColor: color }}
          onClick={() => apply({ ...style, color })} aria-pressed={style.color === color} aria-label={name}>
          {style.color === color && <Check size={15} />}</button>)}
        <input type="color" aria-label="自定义字色" value={style.color}
          onChange={event => apply({ ...style, color: event.target.value })} />
      </div>
      <div>位置
        <div className="sub-segment">
          {positions.map(([position, name]) => <button key={position} aria-pressed={style.position === position}
            onClick={() => apply({ ...style, position })}>{name}</button>)}
        </div>
      </div>
      <div>动画
        <div className="sub-segment">
          {effects.map(([animation, name]) => <button key={animation} aria-pressed={style.animation === animation}
            onClick={() => apply({ ...style, animation })}>{name}</button>)}
        </div>
      </div>
      <label className="sub-switch">半透明黑底
        <input type="checkbox" role="switch" checked={style.backdrop}
          onChange={event => apply({ ...style, backdrop: event.target.checked })} />
      </label>
    </fieldset>
  );
}
