// @ts-ignore -- module Node, utilisé seulement par les tests
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Course, COURSES, type RealCourse, type RealCourseData } from '../src/scene/course';

/** Le D+ affiché sur les cartes (`CourseInfo.dplus`) suit celui que la physique fait rouler (`Course.climb`). */
describe('D+ des parcours', () => {
  for (const info of COURSES) {
    it(info.id, () => {
      let c: Course;
      if (info.id === 'collines') c = new Course();
      else {
        const dir = new URL(`../public/parcours/${info.id}/`, import.meta.url);
        if (!existsSync(new URL('parcours.json', dir))) return;
        const data = JSON.parse(readFileSync(new URL('parcours.json', dir), 'utf8')) as RealCourseData;
        const bin: Uint8Array = readFileSync(new URL('relief.bin', dir));
        const real: RealCourse = { ...data, heights: new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2) };
        c = new Course(1, 1750, 7, real);
      }
      expect(Math.abs(c.climb - info.dplus)).toBeLessThanOrEqual(Math.max(10, info.dplus * 0.08));
    });
  }
});
