import {
  IFCBUILDINGSTOREY, IFCRELAGGREGATES, IFCRELCONTAINEDINSPATIALSTRUCTURE, IFCRELNESTS, type IfcAPI,
} from 'web-ifc';
import type { IfcPieceDetails, IfcPropertyGroup, IfcSpatialIndex, IfcStorey } from './ifc-data';

type IfcLine = Record<string, unknown> & { type: number; expressID: number };
type ReadLine = (id: number, inverse?: string) => IfcLine | undefined;
const object = (raw: unknown) => raw && typeof raw === 'object' ? raw as Record<string, unknown> : null;
const list = (raw: unknown): unknown[] => raw == null ? [] : Array.isArray(raw) ? raw : [raw];
const number = new Intl.NumberFormat('pt-BR', { maximumSignificantDigits: 20, useGrouping: false });

function text(raw: unknown) {
  const value = object(raw)?.value ?? raw;
  return typeof value === 'string' ? value.trim() || null : null;
}

function references(raw: unknown): number[] {
  return list(raw).flatMap((item) => {
    const handle = object(item);
    if (!handle) return [];
    const { type, value } = handle;
    if (type === 5 && typeof value === 'number' && Number.isInteger(value) && value > 0)
      return [value];
    if (Array.isArray(value)) return references(value);
    return [];
  });
}

function readLines(api: IfcAPI, model: number): ReadLine {
  return (expressId, inverse) => {
    try {
      return api.GetLine(model, expressId, false, !!inverse, inverse) ?? undefined;
    } catch {
      // Uma referência incompleta não deve esconder os dados válidos da peça.
      return undefined;
    }
  };
}

const relations = [
  [IFCRELCONTAINEDINSPATIALSTRUCTURE, 'ContainedInStructure', 'RelatedElements', 'RelatingStructure'],
  [IFCRELAGGREGATES, 'Decomposes', 'RelatedObjects', 'RelatingObject'],
  [IFCRELNESTS, 'Nests', 'RelatedObjects', 'RelatingObject'],
] as const;

const spatialName = (item: IfcLine, id: number) => text(item.Name) ?? text(item.LongName) ?? '#' + id;

function nearestStorey<T>(id: number, storey: (id: number) => T | undefined, parents: (id: number) => number[]) {
  const visited = new Set([id]);
  const queue = [id];
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    const found = storey(current);
    if (found !== undefined) return found;
    for (const parent of parents(current)) {
      if (visited.has(parent)) continue;
      visited.add(parent);
      queue.push(parent);
    }
  }
  return null;
}

function storeyName(id: number, line: ReadLine) {
  return nearestStorey(id, (current) => {
    const item = line(current);
    return item?.type === IFCBUILDINGSTOREY ? spatialName(item, current) : undefined;
  }, (current) => relations.flatMap(([, inverse, , parent]) =>
    references(line(current, inverse)?.[inverse]).flatMap((rel) => references(line(rel)?.[parent]))));
}

/** Índice leve da geometria já tessellada, sem propriedades ou heurísticas de elevação. */
export function readIfcSpatialIndex(api: IfcAPI, model: number, ids: Iterable<number>): IfcSpatialIndex {
  const line = readLines(api, model);
  const eachLine = (type: number, visit: (item: IfcLine, id: number) => void) => {
    const handles = api.GetLineIDsWithType(model, type);
    for (let i = 0, size = handles.size(); i < size; i++) {
      const id = handles.get(i), item = line(id);
      if (item) visit(item, id);
    }
  };
  const storeys = new Map<number, IfcStorey>();
  eachLine(IFCBUILDINGSTOREY, (item, id) => {
    const raw = object(item.Elevation)?.value;
    const elevation = typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
    storeys.set(id, { expressId: id, name: spatialName(item, id), elevation });
  });
  const parents = new Map<number, number[]>();
  for (const [type, , related, relating] of relations) eachLine(type, (rel) => {
    const owners = references(rel[relating]);
    if (!owners.length) return;
    for (const id of references(rel[related])) {
      const current = parents.get(id);
      if (current) current.push(...owners);
      else parents.set(id, [...owners]);
    }
  });
  const elements = Array.from(ids, (expressId) => {
    const item = line(expressId);
    const storeyId = nearestStorey(expressId, (id) => storeys.has(id) ? id : undefined, (id) => parents.get(id) ?? []);
    return {
      expressId, storeyId,
      ifcClass: api.GetNameFromTypeCode(item?.type ?? api.GetLineType(model, expressId)) || null,
      name: text(item?.Name), globalId: text(item?.GlobalId),
    };
  });
  return { storeys: [...storeys.values()], elements };
}

function valueText(raw: unknown, line: ReadLine): string | null {
  if (raw == null) return null;
  if (Array.isArray(raw))
    return raw.map((v) => valueText(v, line)).filter((v) => v !== null).join(' · ') || null;
  const [id] = references(raw);
  if (id !== undefined) {
    const target = line(id);
    return text(target?.Name) ?? text(target?.Identification) ?? '#' + id;
  }
  const value = object(raw)?.value ?? raw;
  if (Array.isArray(value)) return valueText(value, line);
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (typeof value === 'number' && Number.isFinite(value)) return number.format(value);
  return text(value);
}

function unitText(raw: unknown, line: ReadLine) {
  const [id] = references(raw);
  const unit = id ? line(id) : undefined;
  const name = text(unit?.Name);
  if (!name) return '';
  const prefix = text(unit?.Prefix);
  const prefixes: Record<string, string> = {
    MILLI: 'm', CENTI: 'c', DECI: 'd', KILO: 'k', MICRO: 'µ', MEGA: 'M',
  };
  const symbols: Record<string, string> = {
    METRE: 'm', SQUARE_METRE: 'm²', CUBIC_METRE: 'm³', GRAM: 'g', SECOND: 's',
    RADIAN: 'rad', PASCAL: 'Pa', NEWTON: 'N',
  };
  if (symbols[name] && (!prefix || prefixes[prefix])) return (prefix ? prefixes[prefix] : '') + symbols[name];
  return [prefix, name].filter(Boolean).join(' ').replaceAll('_', ' ');
}

function propertyText(property: IfcLine, line: ReadLine) {
  const value = (key: string) => valueText(property[key], line);
  if ('DefiningValues' in property && 'DefinedValues' in property) {
    const from = list(property.DefiningValues), to = list(property.DefinedValues);
    return from.map((v, i) => [valueText(v, line), valueText(to[i], line)].filter(Boolean).join(' → '))
      .filter(Boolean).join(' · ') || null;
  }
  if ('LowerBoundValue' in property || 'UpperBoundValue' in property) {
    return [
      ['Mín.', value('LowerBoundValue')], ['Máx.', value('UpperBoundValue')], ['Referência', value('SetPointValue')],
    ].filter(([, v]) => v !== null).map(([label, v]) => label + ' ' + v).join(' · ') || null;
  }
  return [
    'NominalValue', 'EnumerationValues', 'ListValues', 'PropertyReference',
    'LengthValue', 'AreaValue', 'VolumeValue', 'CountValue', 'WeightValue', 'TimeValue', 'NumberValue',
  ].map(value).find((v) => v !== null) ?? null;
}

function propertyGroup(set: IfcLine, line: ReadLine): IfcPropertyGroup | null {
  const fields: IfcPropertyGroup['fields'] = [];
  const seen = new Set<number>();
  function add(id: number, prefix: string) {
    if (seen.has(id)) return;
    const property = line(id);
    if (!property) return;
    seen.add(id);
    const name = prefix + (text(property.Name) ?? '#' + id);
    const children = [...references(property.HasProperties), ...references(property.HasQuantities)];
    if (children.length) {
      for (const child of children) add(child, name + ' › ');
      return;
    }
    const value = propertyText(property, line);
    const unit = unitText(property.Unit, line);
    fields.push({ name, value: value === null ? 'Não informado' : value + (unit ? ' ' + unit : '') });
  }
  for (const id of [...references(set.HasProperties), ...references(set.Quantities)]) add(id, '');
  if (!fields.length && !('HasProperties' in set) && !('Quantities' in set)) {
    const common = new Set(['type', 'expressID', 'GlobalId', 'OwnerHistory', 'Name', 'Description']);
    for (const [name, raw] of Object.entries(set)) {
      if (common.has(name)) continue;
      const value = valueText(raw, line);
      if (value !== null) fields.push({ name, value });
    }
  }
  return fields.length ? { name: text(set.Name) ?? 'Conjunto #' + set.expressID, fields } : null;
}

export function readIfcPiece(api: IfcAPI, model: number, id: number): IfcPieceDetails {
  const line = readLines(api, model);
  const item = line(id);
  if (!item) throw Error('O elemento selecionado não foi encontrado no IFC.');
  const defined = new Set([
    ...references(line(id, 'IsDefinedBy')?.IsDefinedBy),
    ...references(line(id, 'IsTypedBy')?.IsTypedBy),
  ]);
  const sets = new Set<number>();
  let assignedType: IfcLine | undefined;
  for (const relId of defined) {
    const rel = line(relId);
    for (const pset of references(rel?.RelatingPropertyDefinition)) sets.add(pset);
    for (const typeId of references(rel?.RelatingType)) {
      const type = line(typeId);
      assignedType ??= type;
      for (const pset of references(type?.HasPropertySets)) sets.add(pset);
    }
  }
  const groups = [...sets].flatMap((setId) => {
    const set = line(setId);
    const group = set && propertyGroup(set, line);
    return group ? [group] : [];
  });
  const predefined = (raw: unknown) => {
    const name = text(raw);
    return name && !/^(NOTDEFINED|USERDEFINED)$/i.test(name) ? name : null;
  };
  return {
    expressId: id,
    name: text(item.Name),
    ifcClass: api.GetNameFromTypeCode(item.type) || null,
    elementType: text(assignedType?.Name) ?? text(assignedType?.ElementType) ??
      text(item.ObjectType) ?? predefined(item.PredefinedType) ?? predefined(assignedType?.PredefinedType),
    storey: storeyName(id, line),
    globalId: text(item.GlobalId),
    groups,
  };
}
