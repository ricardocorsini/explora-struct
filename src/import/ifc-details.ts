import { IFCBUILDINGSTOREY, type IfcAPI } from 'web-ifc';
import type { IfcPieceDetails, IfcPropertyGroup } from './ifc-data';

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

function storeyName(id: number, line: ReadLine) {
  const visited = new Set<number>();
  const queue = [id];
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    if (visited.has(current)) continue;
    visited.add(current);
    const item = line(current);
    if (!item) continue;
    if (item.type === IFCBUILDINGSTOREY)
      return text(item.Name) ?? text(item.LongName) ?? '#' + current;
    for (const [key, field] of [
      ['ContainedInStructure', 'RelatingStructure'],
      ['Decomposes', 'RelatingObject'],
      ['Nests', 'RelatingObject'],
    ]) {
      for (const parent of references(line(current, key)?.[key]))
        queue.push(...references(line(parent)?.[field]));
    }
  }
  return null;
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
  const line: ReadLine = (expressId, inverse) => {
    try {
      return api.GetLine(model, expressId, false, !!inverse, inverse) ?? undefined;
    } catch {
      // Uma referência incompleta não deve esconder os dados válidos da peça.
      return undefined;
    }
  };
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
