// Schema-owner comparison preserves string literals while normalizing SQL syntax.
// A CHECK constraint using 'CREATE' is not equivalent to one using 'create'.
export function normalizeSchemaSql(sql){
 const parts=String(sql||'').match(/'(?:''|[^'])*'|--[^\n]*|\/\*[\s\S]*?\*\/|[^']+/g)||[];
 return parts.map(part=>part.startsWith("'")?part:part.startsWith('--')||part.startsWith('/*')?'':part.replace(/\bIF\s+NOT\s+EXISTS\b/gi,'').replace(/[\s"`]/g,'').toLowerCase()).join('').replace(/;$/,'');
}
