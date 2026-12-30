import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseFragment } from 'parse5';

const source=fs.readFileSync(new URL('../components/InstructorCourseSelection.tsx',import.meta.url),'utf8');
const output=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const exported={};
vm.runInNewContext(output,{exports:exported,require:id=>{assert.equal(id,'react/jsx-runtime');return jsxRuntime;}});
const {default: CourseSelection, groupInstructorCourses, setCourseGroupSelection}=exported;

const courses=['Simulator Basic Course','EUS','EGD lesion Dx F1','PBL F2','EGD lesion Dx F2','EGD variation','AI Hx. taking training'];
const expectedGeneral=['Simulator Basic Course','EGD lesion Dx F1','EGD variation','AI Hx. taking training'];
const expectedF2=['EGD lesion Dx F2','EUS','PBL F2'];
const plain=value=>JSON.parse(JSON.stringify(value));

test('only the requested F2 report categories move to the lower group',()=>{
    const groups=groupInstructorCourses(courses);
    assert.deepEqual(plain(groups.map(group=>group.courses)),[expectedGeneral,expectedF2]);
    const aliases=groupInstructorCourses(['진단 EUS 강의',' ADVANCED COURSE FOR F2 ','EGD LESION DX F2','pbl f2']);
    assert.deepEqual(plain(aliases.map(group=>group.courses)),[[' ADVANCED COURSE FOR F2 '],['EGD LESION DX F2','진단 EUS 강의','pbl f2']]);
});

function checkboxes(selected) {
    const markup=renderToStaticMarkup(React.createElement(CourseSelection,{courses,selectedCourses:selected,setSelectedCourses(){}}));
    const tree=parseFragment(markup);
    const found=[];
    const visit=node=>{
        if(node.tagName==='label'){
            const input=node.childNodes.find(child=>child.tagName==='input');
            const span=node.childNodes.find(child=>child.tagName==='span');
            const attributes=Object.fromEntries(input.attrs.map(attr=>[attr.name,attr.value]));
            found.push({label:attributes['aria-label']??span.childNodes.map(child=>child.value).join(''),checked:Object.hasOwn(attributes,'checked')});
        }
        node.childNodes?.forEach(visit);
    };
    visit(tree);
    return {markup,values:found};
}

test('each all controls only its own group, and an individual uncheck clears only that all state',()=>{
    let selected=new Set();
    assert.equal(checkboxes(selected).values.filter(item=>item.checked).length,0);
    selected=setCourseGroupSelection(selected,expectedGeneral,true);
    assert.deepEqual(Array.from(selected),expectedGeneral);
    const top=checkboxes(selected);
    assert.equal(top.values.find(item=>item.label==='상단 교육 과정 전체 선택').checked,true);
    assert.equal(top.values.find(item=>item.label==='F2 전체 선택').checked,false);
    assert.match(top.markup,/<h4[^>]*>F2<\/h4>/);
    assert.doesNotMatch(top.markup,/<h4[^>]*>F1<\/h4>/);
    selected=setCourseGroupSelection(selected,expectedF2,true);
    assert.equal(selected.size,courses.length);
    assert.ok(checkboxes(selected).values.every(item=>item.checked));
    selected=setCourseGroupSelection(selected,['EUS'],false);
    assert.equal(checkboxes(selected).values.find(item=>item.label==='상단 교육 과정 전체 선택').checked,true);
    assert.equal(checkboxes(selected).values.find(item=>item.label==='F2 전체 선택').checked,false);
    selected=setCourseGroupSelection(selected,expectedGeneral,false);
    assert.deepEqual(Array.from(selected),['EGD lesion Dx F2','PBL F2']);
    selected=setCourseGroupSelection(selected,expectedF2,false);
    assert.equal(selected.size,0);
});
