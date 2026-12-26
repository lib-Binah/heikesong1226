import React, {useRef, useState} from 'react'
import {Check, ImagePlus, RotateCcw, Trash2} from 'lucide-react'
import {Modal, useApp} from './core'

const key = 'learnmind.appearance.v1'
const presets = {alpine: '晨光湖畔', tide: '碧海', orchid: '流光', mist: '云雾'}
const initial = {scene: 'alpine', image: '', frost: 52, blur: 0}
const validImage = /^data:image\/(webp|png|jpeg);base64,[a-z\d+/=]+$/i

function readAppearance() {
  try {
    const value = JSON.parse(localStorage.getItem(key))
    if (value && typeof value.scene === 'string' && typeof value.image === 'string' && (!value.image || validImage.test(value.image))
        && (Object.hasOwn(presets, value.scene) || (value.scene === 'custom' && value.image))
        && Number.isInteger(value.frost) && value.frost >= 0 && value.frost <= 100
        && Number.isInteger(value.blur) && value.blur >= 0 && value.blur <= 24) return value
  } catch { /* Storage may be disabled in a private window. */ }
  return initial
}

// Keep one bounded, locally encoded copy. No image data goes to the learning API.
async function prepareImage(file) {
  if (!['image/jpeg','image/webp','image/png'].includes(file.type) || file.size > 20 * 1024 ** 2) {
    throw Error('请选择 20 MB 以内的 JPG、PNG 或 WebP 图片。')
  }
  const source = await createImageBitmap(file).catch(() => null)
  if (!source) throw Error('无法读取这张图片，请换一张试试。')
  try {
    const canvas = document.createElement('canvas')
    for (const limit of [2560, 1920, 1280]) {
      const scale = Math.min(1, limit / Math.max(source.width, source.height))
      canvas.width = Math.max(1, Math.round(source.width * scale))
      canvas.height = Math.max(1, Math.round(source.height * scale))
      canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height)
      const url = canvas.toDataURL('image/webp', .88)
      if (url.length < 2400000 && validImage.test(url)) return url
    }
    throw Error('图片压缩后仍然太大，请换一张分辨率更低的图片。')
  } finally { source.close() }
}

const Wallpaper = React.memo(function Wallpaper({scene, image, blur = 0}) {
  const style = {'--blur': blur + 'px'}
  if (scene === 'custom') style.backgroundImage = 'url("' + image + '")'
  return <span className={'wallpaper ' + scene} style={style} aria-hidden="true"/>
})

// The reflection follows the pointer without rerendering the exercise.
function reflect(event) {
  if (event.pointerType !== 'mouse') return
  const face = event.target.closest('nav,.quiz,.plan,.guidance,.roleCard,.skillcard,.library')
  if (!face || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const rect = face.getBoundingClientRect()
  face.style.setProperty('--shine-at', (event.clientX-rect.left)+'px '+(event.clientY-rect.top)+'px')
}

export function Scene({children}) {
  const {modal, close, toast} = useApp()
  const [saved, save] = useState(readAppearance)
  const [draft, preview] = useState(null)
  const editing = modal?.type === 'appearance'
  const value = (editing && draft) || saved
  const commit = () => {
    let message = '外观已保存到此浏览器'
    try { localStorage.setItem(key, JSON.stringify(value)) }
    catch { message = '浏览器存储空间不足或不可用，外观仅在本页生效。' }
    save(value)
    close()
    toast(message)
  }
  return <div className="scene" data-scene={value.scene} style={{'--frost':value.frost / 100}} onPointerMove={reflect}>
    <div className="backdrop"><Wallpaper scene={value.scene} image={value.image} blur={value.blur}/></div>
    {children}
    {editing && <Appearance value={value} preview={preview} commit={commit}/>}
  </div>
}

function Appearance({value, preview, commit}) {
  const file = useRef(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  React.useEffect(() => () => preview(null), [preview])
  const update = changes => { preview({...value, ...changes}); setError('') }
  async function choose(event) {
    const image = event.target.files[0]
    if (!image) return
    event.target.value = ''
    setLoading(true)
    setError('')
    try {
      const url = await prepareImage(image)
      if (file.current) update({scene:'custom', image:url})
    }
    catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }
  const options = value.image ? {...presets, custom: '自选图片'} : presets
  return <Modal title="背景与外观" className="appearance">
    <div className="preview">
      <Wallpaper {...value}/>
      <span className="panel">{options[value.scene]}</span>
    </div>
    <fieldset disabled={loading}>
      <div className="swatches">
        {Object.entries(options).map(([scene,label]) =>
          <button key={scene} aria-pressed={value.scene === scene} onClick={()=>update({scene})}>
            <span><Wallpaper scene={scene} image={value.image}/>{value.scene === scene && <Check size={17}/>}</span>{label}
          </button>)}
      </div>
      <div className="upload">
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={choose}/>
        <button className="secondary" onClick={()=>file.current.click()}><ImagePlus size={18}/>{loading?'正在处理…':value.image?'更换图片':'选择本地图片'}</button>
        {value.image && <button className="icon" title="移除自选图片" aria-label="移除自选图片" onClick={()=>update({image:'',scene:value.scene==='custom'?'alpine':value.scene})}><Trash2 size={18}/></button>}
      </div>
      <small>支持 JPG、PNG、WebP，最大 20 MB。图片仅保存在本机浏览器。</small>
      {error && <p className="warn" role="alert">{error}</p>}
      {[['frost','玻璃磨砂强度',100,'%'],['blur','背景模糊',24,' px']].map(([name,label,max,unit])=>
        <label className="slider" key={name}>
          <span className="between">{label}<span>{value[name]}{unit}</span></span>
          <input type="range" min="0" max={max} aria-label={label} value={value[name]} onChange={e=>update({[name]:Number(e.target.value)})}/>
        </label>)}
      <div className="between">
        <button className="link" onClick={()=>update({...initial,image:value.image})}><RotateCcw size={16}/>恢复默认</button>
        <button className="primary" onClick={commit}>保存外观</button>
      </div>
    </fieldset>
  </Modal>
}
