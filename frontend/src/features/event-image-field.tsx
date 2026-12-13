import {useRef,useState,type DragEvent} from 'react'
import {ImagePlus} from 'lucide-react'
import type {EventRecord} from '../shared/api'
import {EventArt,imageLink,UploadedEventArt} from '../shared/event-art'
import {ErrorNotice,Field} from '../shared/ui'

export type ImageSelection =
  | {mode:'keep'}
  | {mode:'link';url:string}
  | {mode:'file';name:string;base64:string}

const acceptedTypes=['image/jpeg','image/png','image/webp']
const maxFileBytes=10*1024*1024
const maxUploadBytes=256*1024
const jpegPrefix='data:image/jpeg;base64,'

async function encodeImage(file:File) {
  if(!acceptedTypes.includes(file.type)) throw new Error('Choose a JPEG, PNG or WebP image.')
  if(!file.size||file.size>maxFileBytes) throw new Error('Choose an image smaller than 10 MB.')
  const bitmap=await createImageBitmap(file).catch(()=>{throw new Error('This file could not be opened as an image.')})
  try {
    if(bitmap.width*bitmap.height>40_000_000) throw new Error('Choose an image under 40 megapixels.')
    const canvas=document.createElement('canvas')
    const context=canvas.getContext('2d',{alpha:false})
    if(!context) throw new Error('This browser could not prepare the image.')
    for(const maxSide of [1280,960,720]){
      const scale=Math.min(1,maxSide/Math.max(bitmap.width,bitmap.height))
      canvas.width=Math.max(1,Math.round(bitmap.width*scale))
      canvas.height=Math.max(1,Math.round(bitmap.height*scale))
      context.fillStyle='#fff'
      context.fillRect(0,0,canvas.width,canvas.height)
      context.drawImage(bitmap,0,0,canvas.width,canvas.height)
      const data=canvas.toDataURL('image/jpeg',.82)
      const base64=data.slice(jpegPrefix.length)
      const size=base64.length/4*3-(base64.length-base64.replace(/=+$/,'').length)
      if(data.startsWith(jpegPrefix)&&size<=maxUploadBytes) return base64
    }
    throw new Error('This image could not fit within the upload limit. Choose a smaller file.')
  } finally {
    bitmap.close()
  }
}

export function EventImageField({event,selection,onChange,onBusy,disabled=false}:{
  event?:EventRecord;selection:ImageSelection;onChange:(selection:ImageSelection)=>void
  onBusy:(busy:boolean)=>void;disabled?:boolean
}){
  const input=useRef<HTMLInputElement>(null)
  const encoding=useRef(false)
  const [active,setActive]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState<unknown>(null)
  const link=selection.mode==='link'?selection.url:selection.mode==='keep'?event?.imageUrl??'':''
  const stored=selection.mode==='keep'&&event?.hasImageFile
  const hasPreview=selection.mode==='file'||stored||imageLink(link.trim())

  async function choose(files:FileList){
    if(!files.length||disabled||encoding.current) return
    if(files.length!==1){setError(new Error('Choose one image per event.'));return}
    const file=files[0]
    encoding.current=true
    setError(null)
    setBusy(true)
    onBusy(true)
    try {
      onChange({mode:'file',name:file.name,base64:await encodeImage(file)})
    } catch(failure) {
      setError(failure)
    } finally {
      encoding.current=false
      setBusy(false)
      onBusy(false)
    }
  }

  function dragOver(e:DragEvent<HTMLDivElement>){
    e.preventDefault()
    e.dataTransfer.dropEffect=disabled||busy?'none':'copy'
    setActive(!disabled&&!busy)
  }

  return <fieldset className="editor-group" disabled={disabled||busy}>
    <legend className="sr-only">Event image (optional)</legend>
    <div className="editor-group-title" aria-hidden="true">Event image <span className="muted">(optional)</span></div>
    <div className="image-drop" role="group" aria-label="Image upload" data-active={active}
      onDragOver={dragOver}
      onDragLeave={e=>{if(!(e.relatedTarget instanceof Node)||!e.currentTarget.contains(e.relatedTarget)) setActive(false)}}
      onDrop={e=>{e.preventDefault();setActive(false);void choose(e.dataTransfer.files)}}>
      <ImagePlus size={24} aria-hidden/>
      <div><p className="drop-title">Drop an image here</p><p id="upload-hint" className="muted">JPEG, PNG or WebP · up to 10 MB</p></div>
      <input ref={input} type="file" accept={acceptedTypes.join(',')} hidden aria-label="Choose image file"
        onChange={e=>{if(e.currentTarget.files) void choose(e.currentTarget.files);e.currentTarget.value=''}}/>
      <button className="button" type="button" aria-describedby="upload-hint" onClick={()=>input.current?.click()}>Choose image</button>
    </div>
    {busy&&<p className="muted" role="status">Preparing image…</p>}
    {selection.mode==='file'&&<p className="image-filename" role="status">{selection.name}</p>}
    {hasPreview&&<>
      {stored&&event?<UploadedEventArt id={event.id} preview/>:null}
      {selection.mode==='file'?<EventArt key={selection.base64} url={jpegPrefix+selection.base64} preview/>:null}
      {imageLink(link.trim())&&<EventArt key={link.trim()} url={link.trim()} preview/>}
      <button className="quiet image-remove" type="button" onClick={()=>{setError(null);onChange({mode:'link',url:''})}}>Remove image</button>
    </>}
    {error!=null&&<ErrorNotice error={error}/>}
    <Field label="Image URL (optional)"><input type="url" maxLength={2048} placeholder="https://" value={link}
      aria-describedby="image-hint" onChange={e=>{setError(null);onChange({mode:'link',url:e.target.value})}}/></Field>
    <p id="image-hint" className="muted">Use a public HTTPS link if your image is already online.</p>
  </fieldset>
}
