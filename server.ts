import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.use(express.json());

  // API Route: Search School from NEIS
  app.get('/api/school', async (req, res) => {
    try {
      const { name } = req.query;
      if (!name) {
        return res.status(400).json({ error: 'School name query is required' });
      }

      const neisUrl = `https://open.neis.go.kr/hub/schoolInfo?Type=json&pIndex=1&pSize=15&SCHUL_NM=${encodeURIComponent(String(name))}`;
      const response = await fetch(neisUrl);
      if (!response.ok) {
        throw new Error(`NEIS API returned status ${response.status}`);
      }
      
      const data = await response.json();
      
      if (data.RESULT && data.RESULT.CODE !== 'INFO-000') {
        return res.json({ schools: [] });
      }
      if (!data.schoolInfo) {
        return res.json({ schools: [] });
      }

      const rows = data.schoolInfo[1].row;
      const schools = rows.map((row: any) => ({
        schoolName: row.SCHUL_NM,
        schoolCode: row.SD_SCHUL_CODE,
        officeCode: row.ATPT_OFCDC_SC_CODE,
        officeName: row.ATPT_OFCDC_SC_NM,
        schoolAddress: row.ORG_RDNMA || row.ORG_LNMAD, // Road name address or land-lot address
      }));

      res.json({ schools });
    } catch (error: any) {
      console.error('School search error:', error);
      res.status(500).json({ error: error.message || 'Failed to search school' });
    }
  });

  // API Route: Fetch Meals from NEIS
  app.get('/api/meals', async (req, res) => {
    try {
      const { officeCode, schoolCode, date } = req.query;
      if (!officeCode || !schoolCode || !date) {
        return res.status(400).json({ error: 'officeCode, schoolCode, and date are required' });
      }

      const neisUrl = `https://open.neis.go.kr/hub/mealServiceDietInfo?Type=json&ATPT_OFCDC_SC_CODE=${officeCode}&SD_SCHUL_CODE=${schoolCode}&MLSV_YMD=${date}`;
      const response = await fetch(neisUrl);
      if (!response.ok) {
        throw new Error(`NEIS API returned status ${response.status}`);
      }

      const data = await response.json();
      
      if (data.RESULT && data.RESULT.CODE !== 'INFO-000') {
        if (data.RESULT.CODE === 'INFO-200') {
          return res.json({ meals: [] });
        }
        return res.status(400).json({ error: data.RESULT.MESSAGE });
      }

      if (!data.mealServiceDietInfo) {
        return res.json({ meals: [] });
      }

      const rows = data.mealServiceDietInfo[1].row;
      const meals = rows.map((row: any) => {
        // Clean dish names:
        // Remove allergy indicators like (1.2.3.4.5) and strip trailing spaces or stars
        const rawDishes = row.DDISH_NM.split(/<br\s*\/?>|\n/);
        const dishes = rawDishes
          .map((d: string) => d.replace(/\([^)]*\)/g, '').replace(/[*]+/g, '').replace(/\s+/g, ' ').trim())
          .filter((d: string) => d.length > 0);

        // Nutrition parsing:
        const nutrition = parseNutrition(row.NTR_INFO);

        return {
          mealCode: row.MMEAL_SC_CODE, // 1: 조식, 2: 중식, 3: 석식
          mealName: row.MMEAL_SC_NM,
          date: row.MLSV_YMD,
          dishes,
          rawDishes: row.DDISH_NM,
          calorie: row.CAL_INFO,
          nutrition,
        };
      });

      res.json({ meals });
    } catch (error: any) {
      console.error('Meal fetch error:', error);
      res.status(500).json({ error: error.message || 'Failed to fetch meals' });
    }
  });

  // Helper function to parse nutrition
  function parseNutrition(ntrInfo: string) {
    const result = { carb: '0g', protein: '0g', fat: '0g' };
    if (!ntrInfo) return result;
    
    const lines = ntrInfo.split(/<br\s*\/?>|\n/);
    for (const line of lines) {
      if (line.includes('탄수화물')) {
        const match = line.match(/:\s*([0-9.]+)/);
        if (match) result.carb = `${Math.round(parseFloat(match[1]))}g`;
      } else if (line.includes('단백질')) {
        const match = line.match(/:\s*([0-9.]+)/);
        if (match) result.protein = `${Math.round(parseFloat(match[1]))}g`;
      } else if (line.includes('지방')) {
        const match = line.match(/:\s*([0-9.]+)/);
        if (match) result.fat = `${Math.round(parseFloat(match[1]))}g`;
      }
    }
    return result;
  }

  // API Route: Generate Gemini Review
  app.post('/api/review', async (req, res) => {
    try {
      const { mealName, date, schoolName, calorie, nutrition, dishes } = req.body;
      if (!dishes || !Array.isArray(dishes) || dishes.length === 0) {
        return res.status(400).json({ error: 'Dishes list is required' });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(400).json({ 
          error: 'GEMINI_API_KEY_MISSING',
          message: 'Gemini API 키가 설정되지 않았습니다. AI Studio의 Settings > Secrets 패널에서 GEMINI_API_KEY를 추가해주세요.'
        });
      }

      // Lazy initialization of Gemini client
      const ai = new GoogleGenAI({
        apiKey: apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const dishesStr = dishes.join(', ');
      const prompt = `
너는 고등학교 급식 메뉴를 맛깔나고 유쾌하며 센스 터지게 리뷰하는 '급식 요정 AI'야.
아래의 급식 메뉴 정보를 분석해서 고등학생들이 완전 즐거워하고 공부할 힘이 솟구치도록 '재미있는 메뉴 한줄평'을 작성해줘.

학교명: ${schoolName || '우리 학교'}
급식 종류: ${mealName || '중식'}
날짜: ${date}
급식 식단 리스트: ${dishesStr}
칼로리: ${calorie || '정보 없음'}
영양 정보: 탄수화물 ${nutrition?.carb || '0g'}, 단백질 ${nutrition?.protein || '0g'}, 지방 ${nutrition?.fat || '0g'}

요구사항:
1. 반말 혹은 아주 친근하고 다정한 반존대를 사용해라.
2. 고등학생 유행어나 드립을 자연스럽게 섞어서 진짜 친근한 급식 요정이나 급식실 메이트처럼 귀엽게 말해라.
3. 메뉴 중 대표적인 것들(예: 고기 반찬, 디저트 등)의 조합이 내는 맛의 밸런스나, 영양적 조화(예: 단백질 완벽 보충, 비타민 충전 등)를 센스있게 드립으로 칭찬해라.
4. 공부하느라 수고하는 학생들의 영혼을 울려주고 힘을 복돋아주는 화이팅 멘트로 유쾌하게 격려해줘.
5. "한줄평:" 같은 서두나 말머리, 해시태그 등은 절대 넣지 마라.
6. 오직 한줄평 본문만 따옴표 없이 100자~150자 내외의 텍스트로 깔끔하고 맛있게 반환해줘.
`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.5-flash',
        contents: prompt,
      });

      const review = response.text?.trim() || '';
      res.json({ review });
    } catch (error: any) {
      console.error('Gemini processing error:', error);
      res.status(500).json({ error: error.message || 'Gemini API 호출에 실패했습니다.' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);
    
    app.use('*', async (req, res, next) => {
      const url = req.originalUrl;
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        let html = fs.readFileSync(indexPath, 'utf-8');
        html = await vite.transformIndexHtml(url, html);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  } else {
    // Serve static files in production
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist/index.html'));
    });
  }

  const port = 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server is running on port ${port}`);
  });
}

startServer();
