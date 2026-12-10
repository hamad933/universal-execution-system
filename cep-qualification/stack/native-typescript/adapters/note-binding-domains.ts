import {createDomainBindingInputAdapter} from '../foundation/notes/note-binding.js';

export const LIBRARY_NOTE_BINDING_INPUT_ADAPTER=createDomainBindingInputAdapter({
  id:'LibraryNoteBindingInputAdapter',domainKind:'library',surfaceId:'library',allowedSourceFields:['documentId','objectId','blockId','sourceRange']
});
export const LEARN_NOTE_BINDING_INPUT_ADAPTER=createDomainBindingInputAdapter({
  id:'LearnNoteBindingInputAdapter',domainKind:'learn',surfaceId:'learn',allowedSourceFields:['documentId','objectId','blockId','sourceRange']
});
export const SPATIAL_NOTE_BINDING_INPUT_ADAPTER=createDomainBindingInputAdapter({
  id:'SpatialNoteBindingInputAdapter',domainKind:'spatial',surfaceId:'visualize',allowedSourceFields:['objectId','sourceRange']
});

type NoteBindingRequest = {
  noteId?: unknown; documentId?: unknown; kuId?: unknown; objectId?: unknown;
  blockId?: unknown; selection?: unknown; sourceRange?: unknown; route?: unknown;
  availability?: unknown; sourceLabel?: unknown; sourceMetadata?: unknown;
  contextMetadata?: unknown; revisions?: unknown;
};
type NoteBindingPayload = {
  noteId?: unknown; domainKind: string; surfaceId: string;
  source: Record<string, unknown>; route?: unknown; availability?: unknown;
  sourceDocumentId?: unknown; sourceLabel?: unknown; sourceMetadata?: unknown;
  contextMetadata?: unknown; revisions?: unknown;
};
const present=(object: Record<string, unknown>,key:string,value:unknown)=>{if(value!==undefined&&value!==null)object[key]=value;return object};

export function libraryNoteBindingInput({noteId,documentId,kuId,objectId,blockId,selection,sourceRange,route,availability,sourceLabel,sourceMetadata,contextMetadata,revisions}:NoteBindingRequest={}){
  const source: Record<string,unknown>={};present(source,'documentId',documentId??kuId);present(source,'objectId',objectId);present(source,'blockId',blockId);present(source,'sourceRange',sourceRange??selection);
  const input:NoteBindingPayload={noteId,domainKind:'library',surfaceId:'library',source,route,availability};
  if(documentId!==undefined&&kuId!==undefined)input.sourceDocumentId=kuId;
  for(const [key,value] of Object.entries({sourceLabel,sourceMetadata,contextMetadata,revisions}))if(value!==undefined)input[key]=value;
  return LIBRARY_NOTE_BINDING_INPUT_ADAPTER.input(input);
}

export function learnNoteBindingInput({noteId,documentId,objectId,blockId,sourceRange,route,availability,sourceLabel,sourceMetadata,contextMetadata,revisions}:NoteBindingRequest={}){
  const source: Record<string,unknown>={};present(source,'documentId',documentId);present(source,'objectId',objectId);present(source,'blockId',blockId);present(source,'sourceRange',sourceRange);
  const input:NoteBindingPayload={noteId,domainKind:'learn',surfaceId:'learn',source,route,availability};
  for(const [key,value] of Object.entries({sourceLabel,sourceMetadata,contextMetadata,revisions}))if(value!==undefined)input[key]=value;
  return LEARN_NOTE_BINDING_INPUT_ADAPTER.input(input);
}

export function spatialNoteBindingInput({noteId,objectId,sourceRange,route,availability,sourceLabel,sourceMetadata,contextMetadata,revisions}:NoteBindingRequest={}){
  const source: Record<string,unknown>={};present(source,'objectId',objectId);present(source,'sourceRange',sourceRange);
  const input:NoteBindingPayload={noteId,domainKind:'spatial',surfaceId:'visualize',source,route,availability};
  for(const [key,value] of Object.entries({sourceLabel,sourceMetadata,contextMetadata,revisions}))if(value!==undefined)input[key]=value;
  return SPATIAL_NOTE_BINDING_INPUT_ADAPTER.input(input);
}

export function libraryDonorNoteBindingInput(note,{availability={state:'available',evidence:{kind:'CURRENT_LIBRARY_FIXTURE'}},sourceLabel}: {availability?: unknown; sourceLabel?: unknown}={}){
  return libraryNoteBindingInput({noteId:note.id,kuId:note.binding.kuId,blockId:note.binding.blockId,selection:note.binding.selection??undefined,route:note.binding.route,availability,sourceLabel});
}

/** Route binding only; source identity comes from the current domain. */
export function routedNoteBindingInputFactory(domainKind,surfaceId){
  const adapter=createDomainBindingInputAdapter({id:`${surfaceId}NoteBindingInputAdapter`,domainKind,surfaceId,allowedSourceFields:['documentId','objectId','blockId','sourceRange']});
  return ({noteId,documentId,objectId,blockId,sourceRange,route,availability,sourceLabel}:NoteBindingRequest={})=>{const source: Record<string,unknown>={};for(const [key,value] of Object.entries({documentId,objectId,blockId,sourceRange}))present(source,key,value);const input:NoteBindingPayload={noteId,domainKind,surfaceId,source,route,availability};present(input,'sourceLabel',sourceLabel);return adapter.input(input);};
}
