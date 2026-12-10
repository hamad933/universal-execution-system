/** Versioned presentation preferences, owned and persisted by ScopedPreferencesOwner. */
export const WORKSPACE_VIEW_CONTRACT=Object.freeze({id:'WorkspaceViewPresentationContract',version:'1.0.0',owner:'WorkspaceFoundation',persistenceOwner:'ScopedPreferencesOwner'});


export const WORKSPACE_VIEW_COMPONENT_GROUPS=Object.freeze({toolbar:'chrome',globalNavigation:'chrome',surfaceNavigation:'chrome',breadcrumbs:'chrome',left:'panes',right:'panes',top:'panes',bottom:'panes',localNavigation:'navigation',contextToolbar:'actions',selectionToolbar:'actions',minimap:'aids',grid:'aids',legend:'aids',quickNotes:'utilities',stickyNotes:'utilities',terminal:'utilities'});
const groups=new Set        (Object.values(WORKSPACE_VIEW_COMPONENT_GROUPS));
export function readWorkspaceView(value        )                   {
 if(value==='')return {version:1,components:{},groups:{}};
 if(typeof value!=='string')throw Error('WORKSPACE_VIEW_INVALID_SERIALIZATION');
 const data=JSON.parse(value);if(!data||data.version!==1||Object.keys(data).some(k=>!['version','components','groups'].includes(k)))throw Error('WORKSPACE_VIEW_INVALID_VERSION');
 for(const [field,allowed] of [['components',['show','hide','auto']],['groups',['show','hide']]]         ){const records=data[field];if(!records||typeof records!=='object'||Array.isArray(records))throw Error('WORKSPACE_VIEW_INVALID_'+field);for(const [key,mode] of Object.entries(records)){if(!(field==='components'?Object.hasOwn(WORKSPACE_VIEW_COMPONENT_GROUPS,key):groups.has(key))||!allowed.includes(mode         ))throw Error('WORKSPACE_VIEW_INVALID_'+field+':'+key);}}
 return data;
}
export function workspaceVisibility(values                       ,id       ){
 if(!Object.hasOwn(WORKSPACE_VIEW_COMPONENT_GROUPS,id))throw Error('WORKSPACE_VIEW_UNKNOWN_COMPONENT:'+id);
 const global=readWorkspaceView(values.workspaceViewGlobal??''),surface=readWorkspaceView(values.workspaceViewSurface??''),group=WORKSPACE_VIEW_COMPONENT_GROUPS[id];
 const groupMode=surface.groups[group]??global.groups[group];
 const preferred=surface.components[id]??global.components[id]??'auto';
 const mode=preferred==='auto'?(global.components[id]??'auto'):preferred;
 return {preferred,mode:groupMode==='hide'?'hide':mode,source:groupMode==='hide'?'group':surface.components[id]&&surface.components[id]!=='auto'?'surface':global.components[id]?'global':'auto',group};
}
