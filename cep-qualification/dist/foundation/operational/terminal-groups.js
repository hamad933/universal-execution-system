import {productText as T} from '../global/preferences/language-policy.js';








const leaf = (node     )              => 'group' in node;
function replace(node          ,key       ,replacement          )           {
  if (!node) return null;
  if (leaf(node)) return node.group === key ? replacement : node;
  const first = replace(node.first,key,replacement), second = replace(node.second,key,replacement);
  if (!first || !second) return first || second;
  return {...node,first,second};
}

export class TerminalGroups {
  groups = new Map                      ();
  root           = null;
  current             = null;
  enabled = false;
  seen = new Set        ();

  sync(tabs         ,active            ) {
    const valid = new Set(tabs);
    for (const group of this.groups.values()) {
      group.tabs = group.tabs.filter(tab => valid.has(tab) || !this.seen.has(tab));
      if (!group.tabs.includes(group.active)) group.active = group.tabs[0] ?? null;
      if (!group.tabs.length) this.remove(group.id);
    }
    for (const id of tabs) this.seen.add(id);
    const selected = this.groupOf(active);
    if (selected) {
      this.current = selected.id;
      selected.active = active;
    }
    const group = this.groups.get(this.current) || this.groups.values().next().value;
    const unplaced = tabs.filter(tab => !this.groupOf(tab));
    if (unplaced.length) {
      const destination = group || this.make([],null);
      destination.tabs.push(...unplaced);
      destination.active ??= unplaced[0];
      if (!this.root && !destination.geometry) this.root = {group:destination.id};
      if (!this.current) this.current = destination.id;
      if (unplaced.includes(active)) {
        this.current = destination.id;
        destination.active = active;
      }
    }
    for (const group of this.groups.values()) {
      if (!valid.has(group.active)) group.active = group.tabs.find(tab => valid.has(tab)) ?? group.active;
    }
  }

  groupOf(tab            ) {
    if (!tab) return null;
    for (const group of this.groups.values()) if (group.tabs.includes(tab)) return group;
    return null;
  }

  replacePresentation(previous       ,replacement       ) {
    const group=this.groupOf(previous);
    if(!group||this.groupOf(replacement))return false;
    group.tabs[group.tabs.indexOf(previous)]=replacement;
    if(group.active===previous)group.active=replacement;
    return true;
  }

  visibleTree(available            ,node=this.root)           {
    if(!node)return null;
    if(leaf(node))return this.groups.get(node.group)?.tabs.some(id=>available.has(id))?node:null;
    const first=this.visibleTree(available,node.first),second=this.visibleTree(available,node.second);
    if(!first||!second)return first||second;
    return first===node.first&&second===node.second?node:{
      id:node.id,axis:node.axis,first,second,
      get ratio(){return node.ratio;},
      set ratio(value){node.ratio=value;},
    };
  }

  make(tabs         ,geometry              ) {
    const group               = {id:crypto.randomUUID(),tabs:[...tabs],active:tabs[0] ?? null,geometry,minimized:false};
    this.groups.set(group.id,group);
    return group;
  }

  remove(id       ) {
    this.groups.delete(id);
    this.root = replace(this.root,id,null);
    if (this.current === id) this.current = this.groups.keys().next().value ?? null;
  }

  move(tab       ,target            ) {
    const from = this.groupOf(tab);
    if (!from) return false;
    if ('geometry' in target && from.tabs.length === 1) return this.moveGroup(from.id,target);
    const to = 'group' in target ? this.groups.get(target.group) : null;
    if ('group' in target && (!to || (target.edge && (to.geometry || from===to && from.tabs.length===1)))) return false;
    if (to && !('geometry' in target) && !target.edge) {
      if (target.at === tab) return false;
      this.extract(from,tab);
      const index = target.at ? to.tabs.indexOf(target.at) : to.tabs.length;
      to.tabs.splice(index < 0 ? to.tabs.length : index,0,tab);
      to.active = tab;
      this.current = to.id;
    } else {
      this.extract(from,tab);
      const group = this.make([tab],'geometry' in target ? target.geometry : null);
      this.current = group.id;
      if (to && 'group' in target) this.split(to.id,group.id,target.edge);
    }
    if (!from.tabs.length) this.remove(from.id);
    this.enabled = true;
    return true;
  }

  extract(group              ,tab       ) {
    const index = group.tabs.indexOf(tab);
    group.tabs.splice(index,1);
    if (group.active === tab) group.active = group.tabs[index] ?? group.tabs[index-1] ?? null;
  }

  moveGroup(id       ,target            ) {
    const group = this.groups.get(id);
    if (!group || ('group' in target && target.group === id)) return false;
    this.enabled = true;
    if ('geometry' in target) {
      this.root = replace(this.root,id,null);
      group.geometry = target.geometry;
      this.current = id;
      return true;
    }
    const to = this.groups.get(target.group);
    if (!to || (target.edge && to.geometry)) return false;
    if (target.edge) {
      this.root = replace(this.root,id,null);
      group.geometry = null;
      this.split(to.id,id,target.edge);
      this.current = id;
      return true;
    }
    const index = target.at ? to.tabs.indexOf(target.at) : to.tabs.length;
    to.tabs.splice(index < 0 ? to.tabs.length : index,0,...group.tabs);
    to.active = group.active;
    this.remove(id);
    this.current = to.id;
    return true;
  }

  split(target       ,id       ,edge                                                         ) {
    const before = edge === 'left' || edge === 'top';
    const ids = before ? [id,target] : [target,id];
    this.root = replace(this.root,target,{id:crypto.randomUUID(),axis:edge==='left'||edge==='right'?'horizontal':'vertical',
      ratio:0.5,first:{group:ids[0]},second:{group:ids[1]}});
  }

  dock(id       ) {
    const group = this.groups.get(id);
    if (!group?.geometry) return false;
    group.geometry = null;
    if (!this.root) this.root = {group:id};
    else this.root = {id:crypto.randomUUID(),axis:'horizontal',ratio:0.5,first:this.root,second:{group:id}};
    this.current = id;
    return true;
  }

  shift(id       , delta       ) {
    const group = this.groups.get(id);
    const current = group?.tabs.indexOf(group.active) ?? -1;
    if (current < 0 || !group.tabs[current + delta]) return false;
    const [tab] = group.tabs.splice(current,1);
    group.tabs.splice(current + delta,0,tab);
    return true;
  }

  resetAttached(tabs         ,active            ) {
    if(!tabs.length)return false;
    const attached=new Set(tabs);
    const original=this.groupOf(tabs[0]);
    if(original&&!original.geometry&&!original.minimized&&tabs.every(tab=>original.tabs.includes(tab)))return false;
    for(const group of [...this.groups.values()]){
      group.tabs=group.tabs.filter(tab=>!attached.has(tab));
      if(!group.tabs.length)this.remove(group.id);
      else if(!group.tabs.includes(group.active))group.active=group.tabs[0];
    }
    const group=this.make(tabs,null);
    if(active&&attached.has(active))group.active=active;
    const leaf={group:group.id};
    this.root=this.root?{id:crypto.randomUUID(),axis:'horizontal',ratio:0.5,first:this.root,second:leaf}:leaf;
    this.current=group.id;
    this.enabled=true;
    return true;
  }

  toPreference() {
    return JSON.stringify({version:1,root:this.root,groups:[...this.groups.values()],current:this.current});
  }

  restore(value       ) {
    if (!value) return false;
    try {
      const data = JSON.parse(value);
      if (data.version !== 1 || !Array.isArray(data.groups)) return false;
      const groups = new Map                      (), seenTabs = new Set        (), seenTiles = new Set        ();
      for (const group of data.groups) {
        if (typeof group.id !== 'string' || groups.has(group.id) || !Array.isArray(group.tabs) ||
          group.tabs.some(id => typeof id !== 'string' || seenTabs.has(id) || !seenTabs.add(id)) ||
          !group.tabs.includes(group.active) ||
          (group.geometry !== null && !['x','y','width','height'].every(key => Number.isFinite(group.geometry?.[key])))) return false;
        groups.set(group.id,group);
      }
      const valid = (node          )         => {
        if (node === null) return true;
        if (typeof node !== 'object' || !node) return false;
        if (leaf(node)) {
          if (!groups.has(node.group) || groups.get(node.group).geometry || seenTiles.has(node.group)) return false;
          seenTiles.add(node.group);
          return true;
        }
        return ['horizontal','vertical'].includes(node.axis) && Number.isFinite(node.ratio) &&
          node.ratio >= 0.08 && node.ratio <= 0.92 && !!node.first && !!node.second && valid(node.first) && valid(node.second);
      };
      if (!valid(data.root) || [...groups].some(([id,group]) => !group.geometry && !seenTiles.has(id))) return false;
      this.groups = groups;
      this.root = data.root;
      this.current = groups.has(data.current) ? data.current : null;
      this.enabled = true;
      return true;
    } catch {
      return false;
    }
  }
}

export function mountTerminalGroupTree(container            ,tree          ,
  renderGroup                                   ,save                         ,snapshot           =()=>'') {
  if (!tree) return;
  if (leaf(tree)) { renderGroup(container,tree.group); return; }
  const split = document.createElement('div');
  split.className = 'cep-terminal-split';
  split.dataset.axis = tree.axis;
  const first = document.createElement('div'), second = document.createElement('div'), divider = document.createElement('div');
  divider.className = 'cep-terminal-divider';
  divider.setAttribute('role','separator');
  divider.setAttribute('aria-label',T('تغيير حجم مجموعات الطرفية','Resize terminal groups'));
  divider.setAttribute('aria-orientation',tree.axis==='horizontal'?'vertical':'horizontal');
  divider.tabIndex = 0;
  const ratio = value => {
    tree.ratio = Math.max(0.08,Math.min(0.92,value));
    split.style.setProperty('--cep-group-ratio',String(tree.ratio));
    divider.setAttribute('aria-valuenow',String(Math.round(tree.ratio * 100)));
  };
  ratio(tree.ratio);
  divider.onpointerdown = event => {
    if (event.button !== 0) return;
    event.stopPropagation();
    divider.setPointerCapture(event.pointerId);
    const old=tree.ratio,previous=snapshot();
    const move = (e             ) => {
      const box = split.getBoundingClientRect();
      ratio(tree.axis==='horizontal'?(e.clientX-box.left)/box.width:(e.clientY-box.top)/box.height);
    };
    const finish = (e             ) => {
      divider.removeEventListener('pointermove',move);
      divider.removeEventListener('pointerup',finish);
      divider.removeEventListener('pointercancel',finish);
      if (e.type==='pointercancel') ratio(old);
      else if(old!==tree.ratio)save(previous);
    };
    divider.addEventListener('pointermove',move);
    divider.addEventListener('pointerup',finish);
    divider.addEventListener('pointercancel',finish);
  };
  divider.onkeydown = event => {
    const arrows = tree.axis==='horizontal'?['ArrowLeft','ArrowRight']:['ArrowUp','ArrowDown'];
    if (!arrows.includes(event.key)) return;
    event.preventDefault();
    const old=tree.ratio,previous=snapshot();
    ratio(tree.ratio + (event.key===arrows[0]?-0.04:0.04));
    if(old!==tree.ratio)save(previous);
  };
  split.append(first,divider,second);
  container.append(split);
  mountTerminalGroupTree(first,tree.first,renderGroup,save,snapshot);
  mountTerminalGroupTree(second,tree.second,renderGroup,save,snapshot);
}
