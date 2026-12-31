'use client';
import {useEditor,EditorContent,useEditorState} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {Markdown} from '@tiptap/markdown';
import {TableKit} from '@tiptap/extension-table';
import {Bold,Italic,List,ListOrdered,Quote,Link2,Unlink,Undo2,Redo2,Eye,PenLine,RemoveFormatting} from 'lucide-react';
import {useRef,useState} from 'react';
import {Select} from './select';
import {useAllowed} from './permissions';
const EMPTY_TOOLBAR={bold:false,italic:false,bullet:false,ordered:false,quote:false,link:false,h2:false,h3:false,undo:false,redo:false};
const allowedLink=(url:string)=>{try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}};
export default function VisualArticleEditor({value,onChange}:{value:string;onChange:(markdown:string)=>void}){
 const [preview,setPreview]=useState(false),[linkOpen,setLinkOpen]=useState(false),[url,setUrl]=useState(''),[error,setError]=useState('');
 const [words,setWords]=useState(value.trim()?value.trim().split(/\s+/).length:0),[dirty,setDirty]=useState(false);
 const baseline=useRef('');
 const canEdit=useAllowed('edit_content');
 const editor=useEditor({
  immediatelyRender:false,editable:canEdit,
  extensions:[StarterKit.configure({heading:{levels:[2,3]},underline:false,link:{openOnClick:false,defaultProtocol:'https',isAllowedUri:allowedLink,HTMLAttributes:{rel:'noopener noreferrer',target:null}}}),TableKit,Markdown],
  content:value.replace(/<\/?[a-z][^>]*>/gi,tag=>tag.replaceAll('<','&lt;').replaceAll('>','&gt;')),
  contentType:'markdown',
  editorProps:{attributes:{class:'article-prose rich-editor-content','aria-label':'Article content','aria-multiline':'true',role:'textbox',spellcheck:'true'}},
  onCreate:({editor})=>{baseline.current=editor.getMarkdown();setWords(editor.getText().trim()?editor.getText().trim().split(/\s+/).length:0);},
  onUpdate:({editor})=>{const markdown=editor.getMarkdown();onChange(markdown);setDirty(markdown!==baseline.current);setWords(editor.getText().trim()?editor.getText().trim().split(/\s+/).length:0);},
 });
 const state=useEditorState({editor,selector:({editor:e})=>e?{bold:e.isActive('bold'),italic:e.isActive('italic'),bullet:e.isActive('bulletList'),ordered:e.isActive('orderedList'),quote:e.isActive('blockquote'),link:e.isActive('link'),h2:e.isActive('heading',{level:2}),h3:e.isActive('heading',{level:3}),undo:e.can().undo(),redo:e.can().redo()}:EMPTY_TOOLBAR})??EMPTY_TOOLBAR;
 if(!editor)return <div className="rich-editor-loading">Loading editor…</div>;
 function button(label:string,Icon:typeof Bold,action:()=>void,active=false,disabled=false){return <button type="button" title={label} aria-label={label} aria-pressed={active} disabled={preview||!canEdit||disabled} onMouseDown={e=>e.preventDefault()} onClick={action}><Icon size={17}/></button>;}
 function applyLink(){if(!editor)return;if(!allowedLink(url)){setError('Enter an HTTPS link without login credentials.');return;}editor.chain().focus().extendMarkRange('link').setLink({href:url}).run();setLinkOpen(false);setError('');}
 return <div className={`rich-editor ${preview?'is-preview':''}`}>
 <div className="rich-editor-toolbar" role="toolbar" aria-label="Article formatting">
 <Select aria-label="Text style" value={state.h2?'h2':state.h3?'h3':'paragraph'} disabled={preview||!canEdit} className="input rich-editor-style" onChange={e=>{if(e.target.value==='paragraph')editor.chain().focus().setParagraph().run();else editor.chain().focus().toggleHeading({level:e.target.value==='h2'?2:3}).run();}}><option value="paragraph">Normal text</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option></Select>
 <span className="rich-toolbar-group">{button('Bold',Bold,()=>editor.chain().focus().toggleBold().run(),state.bold)}{button('Italic',Italic,()=>editor.chain().focus().toggleItalic().run(),state.italic)}</span>
 <span className="rich-toolbar-group">{button('Bulleted list',List,()=>editor.chain().focus().toggleBulletList().run(),state.bullet)}{button('Numbered list',ListOrdered,()=>editor.chain().focus().toggleOrderedList().run(),state.ordered)}{button('Quote',Quote,()=>editor.chain().focus().toggleBlockquote().run(),state.quote)}</span>
 <span className="rich-toolbar-group">{button('Add or edit link',Link2,()=>{setUrl(editor.getAttributes('link').href??'');setError('');setLinkOpen(v=>!v);},state.link)}{state.link&&button('Remove link',Unlink,()=>editor.chain().focus().unsetLink().run())}{button('Clear formatting',RemoveFormatting,()=>editor.chain().focus().unsetAllMarks().clearNodes().run())}</span>
 <span className="rich-toolbar-group">{button('Undo',Undo2,()=>editor.chain().focus().undo().run(),false,!state.undo)}{button('Redo',Redo2,()=>editor.chain().focus().redo().run(),false,!state.redo)}</span>
 <button type="button" className="rich-preview-toggle" disabled={!canEdit} aria-pressed={preview} onClick={()=>{editor.setEditable(preview,false);setPreview(v=>!v);setLinkOpen(false);}}>{preview?<PenLine size={15}/>:<Eye size={15}/>} {preview?'Edit':'Preview'}</button>
 </div>
 {linkOpen&&<div className="rich-link-panel"><label><span className="label">Link URL</span><input autoFocus className="input" inputMode="url" value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://yourwebsite.com/article" onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();applyLink();}if(e.key==='Escape'){e.preventDefault();setLinkOpen(false);editor.commands.focus();}}}/><small className="field-note">One full address, starting with https://.</small></label><button type="button" className="btn-primary btn-sm" onClick={applyLink}>Apply link</button><button type="button" className="btn btn-sm" onClick={()=>setLinkOpen(false)}>Cancel</button>{error&&<p role="alert">{error}</p>}</div>}
 <EditorContent editor={editor}/>
 <div className="rich-editor-footer"><span>{words.toLocaleString()} words</span><span>{!canEdit?'Read only':preview?'Preview':dirty?'Unsaved changes':'Saved article'}</span></div>
 </div>;
}
