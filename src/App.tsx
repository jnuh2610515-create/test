import React, { useState, useEffect } from 'react';
import { 
  Calendar as CalendarIcon, 
  Search, 
  Sparkles, 
  RotateCw, 
  ChevronLeft, 
  ChevronRight, 
  GraduationCap, 
  Utensils, 
  Flame, 
  School, 
  MapPin, 
  AlertCircle, 
  Coffee,
  Check,
  Heart,
  Scale
} from 'lucide-react';

interface SchoolInfo {
  schoolName: string;
  schoolCode: string;
  officeCode: string;
  officeName: string;
  schoolAddress: string;
}

interface MealDetail {
  mealCode: string; // 1: 조식, 2: 중식, 3: 석식
  mealName: string;
  date: string;
  dishes: string[];
  rawDishes: string;
  calorie: string;
  nutrition: {
    carb: string;
    protein: string;
    fat: string;
  };
}

const DEFAULT_SCHOOL: SchoolInfo = {
  schoolName: '서울고등학교',
  schoolCode: '7010057',
  officeCode: 'B10',
  officeName: '서울특별시교육청',
  schoolAddress: '서울특별시 서초구 효령로 358',
};

export default function App() {
  // States
  const [selectedSchool, setSelectedSchool] = useState<SchoolInfo>(() => {
    const saved = localStorage.getItem('selected_school');
    return saved ? JSON.parse(saved) : DEFAULT_SCHOOL;
  });

  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [selectedMealCode, setSelectedMealCode] = useState<string>('2'); // Default to Lunch (중식)
  const [meals, setMeals] = useState<MealDetail[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Gemini state
  const [review, setReview] = useState<string | null>(null);
  const [generatingReview, setGeneratingReview] = useState<boolean>(false);
  const [reviewError, setReviewError] = useState<{ error: string; message?: string } | null>(null);

  // School Search state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<SchoolInfo[]>([]);
  const [searching, setSearching] = useState<boolean>(false);
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Cache reviews to prevent wasteful API requests
  const [reviewCache, setReviewCache] = useState<Record<string, string>>(() => {
    const saved = localStorage.getItem('gemini_review_cache');
    return saved ? JSON.parse(saved) : {};
  });

  // Save school choice to localStorage
  useEffect(() => {
    localStorage.setItem('selected_school', JSON.stringify(selectedSchool));
  }, [selectedSchool]);

  // Save review cache to localStorage
  useEffect(() => {
    localStorage.setItem('gemini_review_cache', JSON.stringify(reviewCache));
  }, [reviewCache]);

  // Fetch meals when selectedSchool or selectedDate changes
  useEffect(() => {
    const fetchMeals = async () => {
      setLoading(true);
      setError(null);
      setMeals([]);
      setReview(null);
      setReviewError(null);

      const yearStr = selectedDate.getFullYear().toString();
      const monthStr = (selectedDate.getMonth() + 1).toString().padStart(2, '0');
      const dateStr = selectedDate.getDate().toString().padStart(2, '0');
      const formattedDate = `${yearStr}${monthStr}${dateStr}`;

      try {
        const res = await fetch(`/api/meals?officeCode=${selectedSchool.officeCode}&schoolCode=${selectedSchool.schoolCode}&date=${formattedDate}`);
        if (!res.ok) {
          const errData = await res.json();
          throw new Error(errData.error || '식단 데이터를 가져오는 중 오류가 발생했습니다.');
        }

        const data = await res.json();
        setMeals(data.meals || []);
      } catch (err: any) {
        console.error('Fetch meals error:', err);
        setError(err.message || '나이스 API 서버 연결에 실패했습니다.');
      } finally {
        setLoading(false);
      }
    };

    fetchMeals();
  }, [selectedSchool, selectedDate]);

  // Select appropriate meal or find the first available if selectedMealCode is not available
  const activeMeal = meals.find(m => m.mealCode === selectedMealCode) || (meals.length > 0 ? meals[0] : null);

  // Set the meal code if the active fallback meal has a different code
  useEffect(() => {
    if (meals.length > 0 && !meals.find(m => m.mealCode === selectedMealCode)) {
      setSelectedMealCode(meals[0].mealCode);
    }
  }, [meals, selectedMealCode]);

  // Handle Gemini Review Generation
  const generateGeminiReview = async (forceRegenerate = false) => {
    if (!activeMeal) return;

    const cacheKey = `${selectedSchool.schoolCode}_${activeMeal.date}_${activeMeal.mealCode}`;
    
    // Check cache first
    if (!forceRegenerate && reviewCache[cacheKey]) {
      setReview(reviewCache[cacheKey]);
      setReviewError(null);
      return;
    }

    setGeneratingReview(true);
    setReview(null);
    setReviewError(null);

    try {
      const res = await fetch('/api/review', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          schoolName: selectedSchool.schoolName,
          mealName: activeMeal.mealName,
          date: activeMeal.date,
          dishes: activeMeal.dishes,
          calorie: activeMeal.calorie,
          nutrition: activeMeal.nutrition,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (data.error === 'GEMINI_API_KEY_MISSING') {
          throw { error: 'API_KEY_MISSING', message: data.message };
        }
        throw { error: 'API_ERROR', message: data.error || 'Gemini API 호출에 실패했습니다.' };
      }

      const generatedText = data.review;
      setReview(generatedText);
      setReviewCache(prev => ({
        ...prev,
        [cacheKey]: generatedText,
      }));
    } catch (err: any) {
      console.error('Review generation error:', err);
      setReviewError(err.error ? err : { error: 'API_ERROR', message: err.message || 'Gemini 가이드 생성을 처리할 수 없습니다.' });
    } finally {
      setGeneratingReview(false);
    }
  };

  // Trigger Gemini review generation automatically when activeMeal changes
  useEffect(() => {
    if (activeMeal) {
      generateGeminiReview();
    }
  }, [activeMeal]);

  // Handle school search
  const handleSchoolSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;

    setSearching(true);
    setSearchError(null);
    setSearchResults([]);

    try {
      const res = await fetch(`/api/school?name=${encodeURIComponent(searchQuery)}`);
      if (!res.ok) {
        throw new Error('학교 검색에 실패했습니다.');
      }
      const data = await res.json();
      setSearchResults(data.schools || []);
      if (data.schools.length === 0) {
        setSearchError('검색 결과가 없습니다. 학교 이름을 다시 확인해주세요.');
      }
    } catch (err: any) {
      setSearchError(err.message || '네트워크 오류가 발생했습니다.');
    } finally {
      setSearching(false);
    }
  };

  // Calendar calculations
  const year = selectedDate.getFullYear();
  const month = selectedDate.getMonth();

  const handlePrevMonth = () => {
    setSelectedDate(new Date(year, month - 1, 1));
  };

  const handleNextMonth = () => {
    setSelectedDate(new Date(year, month + 1, 1));
  };

  const firstDayIndex = new Date(year, month, 1).getDay();
  const totalDays = new Date(year, month + 1, 0).getDate();
  const prevTotalDays = new Date(year, month, 0).getDate();

  const daysArray = [];

  // Previous month padding
  for (let i = firstDayIndex - 1; i >= 0; i--) {
    const day = prevTotalDays - i;
    daysArray.push({
      day,
      isCurrentMonth: false,
      date: new Date(year, month - 1, day),
    });
  }

  // Current month days
  for (let i = 1; i <= totalDays; i++) {
    daysArray.push({
      day: i,
      isCurrentMonth: true,
      date: new Date(year, month, i),
    });
  }

  // Next month padding to fill full 6 rows (42 grid cells)
  const remainingCells = 42 - daysArray.length;
  for (let i = 1; i <= remainingCells; i++) {
    daysArray.push({
      day: i,
      isCurrentMonth: false,
      date: new Date(year, month + 1, i),
    });
  }

  const daysOfWeek = ['일', '월', '화', '수', '목', '금', '토'];

  // Helper to format date label
  const formatDateLabel = (date: Date) => {
    const dStr = date.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' });
    return dStr;
  };

  // Dish keyword matching for food classification tag
  function getDishTag(dishName: string): { text: string; className: string } {
    const name = dishName.trim();
    if (name.includes('밥') || name.includes('볶음밥') || name.includes('덮밥') || name.includes('죽') || name.includes('스파게티') || name.includes('면') || name.includes('우동') || name.includes('파스타') || name.includes('국수')) {
      return { text: '탄수화물', className: 'bg-slate-100 text-slate-500 font-semibold' };
    }
    if (name.includes('찌개') || name.includes('탕') || name.includes('국') || name.includes('수프') || name.includes('찌게')) {
      return { text: '국/찌개', className: 'bg-rose-50 text-rose-500 border border-rose-100 font-semibold' };
    }
    if (name.includes('까스') || name.includes('가스') || name.includes('구이') || name.includes('볶음') || name.includes('찜') || name.includes('튀김') || name.includes('조림') || name.includes('스테이크') || name.includes('불고기') || name.includes('갈비') || name.includes('닭') || name.includes('치킨') || name.includes('고기') || name.includes('제육') || name.includes('탕수육')) {
      return { text: '메인요리', className: 'bg-amber-50 text-amber-600 border border-amber-100 font-semibold' };
    }
    if (name.includes('김치') || name.includes('깍두기') || name.includes('단무지') || name.includes('피클') || name.includes('석박지')) {
      return { text: '김치류', className: 'bg-orange-50 text-orange-500 border border-orange-100 font-semibold' };
    }
    if (name.includes('샐러드') || name.includes('무침') || name.includes('나물') || name.includes('잡채') || name.includes('조림') || name.includes('겉절이') || name.includes('쌈')) {
      return { text: '반찬', className: 'bg-emerald-50 text-emerald-600 border border-emerald-100 font-semibold' };
    }
    if (name.includes('우유') || name.includes('요구르트') || name.includes('음료') || name.includes('주스') || name.includes('과일') || name.includes('떡') || name.includes('빵') || name.includes('케이크') || name.includes('푸딩') || name.includes('요플레') || name.includes('에이드') || name.includes('쥬스')) {
      return { text: '디저트', className: 'bg-blue-50 text-blue-500 border border-blue-100 font-semibold' };
    }
    return { text: '일반식단', className: 'bg-slate-50 text-slate-500 border border-slate-100' };
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col font-sans text-slate-800">
      
      {/* Header Section */}
      <header className="h-20 bg-white border-b border-slate-200 px-6 sm:px-10 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center shadow-md shadow-indigo-100">
            <GraduationCap className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
              나이스 AI 급식 가이드
            </h1>
            <p className="text-xs text-slate-500 font-medium uppercase tracking-wider flex items-center gap-1.5">
              <School className="w-3.5 h-3.5 text-indigo-500" />
              <span>{selectedSchool.schoolName}</span> • <span className="hidden sm:inline">{selectedSchool.officeName}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden md:flex bg-slate-50 rounded-full px-4 py-2 items-center gap-2 border border-slate-100">
            <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse"></div>
            <span className="text-xs font-semibold text-slate-600">NEIS OpenAPI 연동됨</span>
          </div>
          <div className="bg-indigo-50 text-indigo-700 rounded-full px-4 py-2 flex items-center gap-2 border border-indigo-100 shadow-sm shadow-indigo-50">
            <Sparkles className="w-4 h-4 text-indigo-500 animate-pulse" />
            <span className="text-xs font-bold">Gemini 3.5 Flash</span>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col lg:flex-row overflow-visible lg:overflow-hidden">
        
        {/* Sidebar: Calendar & School Search */}
        <aside className="w-full lg:w-80 lg:border-r border-slate-200 bg-white p-6 flex flex-col gap-6 shrink-0 border-b lg:border-b-0">
          
          {/* School Change Selector */}
          <div className="flex flex-col gap-2 bg-slate-50 p-4 rounded-2xl border border-slate-100">
            <div className="flex justify-between items-center">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">나의 학교 설정</span>
              <button 
                onClick={() => setIsSearchOpen(!isSearchOpen)}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 hover:underline flex items-center gap-1 cursor-pointer"
                id="school-search-toggle"
              >
                <Search className="w-3.5 h-3.5" />
                {isSearchOpen ? '닫기' : '학교 변경'}
              </button>
            </div>
            
            {!isSearchOpen ? (
              <div className="mt-1">
                <p className="font-bold text-slate-800 text-sm flex items-center gap-1.5">
                  {selectedSchool.schoolName}
                </p>
                <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1 line-clamp-1">
                  <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                  {selectedSchool.schoolAddress}
                </p>
              </div>
            ) : (
              <form onSubmit={handleSchoolSearch} className="mt-2 flex flex-col gap-2">
                <div className="relative">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="학교 이름을 입력하세요 (예: 서울고)"
                    className="w-full pl-3 pr-8 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                    id="school-search-input"
                  />
                  <button 
                    type="submit" 
                    className="absolute right-2 top-2 text-slate-400 hover:text-indigo-600 cursor-pointer"
                    id="school-search-submit"
                  >
                    <Search className="w-3.5 h-3.5" />
                  </button>
                </div>
                
                {searching && (
                  <p className="text-[10px] text-slate-500 animate-pulse">학교 검색 중...</p>
                )}

                {searchError && (
                  <p className="text-[10px] text-rose-500">{searchError}</p>
                )}

                {searchResults.length > 0 && (
                  <div className="max-h-40 overflow-y-auto bg-white border border-slate-200 rounded-lg divide-y divide-slate-100 shadow-sm" id="school-results">
                    {searchResults.map((school) => (
                      <button
                        key={school.schoolCode}
                        type="button"
                        onClick={() => {
                          setSelectedSchool(school);
                          setIsSearchOpen(false);
                          setSearchQuery('');
                          setSearchResults([]);
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-slate-50 flex flex-col gap-0.5 cursor-pointer"
                      >
                        <span className="text-xs font-semibold text-slate-800 flex items-center gap-1">
                          {school.schoolName}
                          <span className="text-[9px] bg-indigo-50 text-indigo-600 px-1.5 py-0.5 rounded">
                            {school.officeName.replace('특별시', '').replace('광역시', '').replace('특별자치도', '').replace('교육청', '')}
                          </span>
                        </span>
                        <span className="text-[10px] text-slate-400 line-clamp-1">{school.schoolAddress}</span>
                      </button>
                    ))}
                  </div>
                )}
              </form>
            )}
          </div>

          {/* Calendar Block */}
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-800">
                {year}년 {month + 1}월
              </h2>
              <div className="flex gap-1">
                <button 
                  onClick={handlePrevMonth}
                  className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-600 transition-colors cursor-pointer"
                  title="이전 달"
                  id="calendar-prev-month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button 
                  onClick={handleNextMonth}
                  className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-600 transition-colors cursor-pointer"
                  title="다음 달"
                  id="calendar-next-month"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
            
            <div className="grid grid-cols-7 gap-1 text-center">
              {daysOfWeek.map((day) => (
                <div key={day} className={`text-[10px] font-bold mb-2 ${day === '일' ? 'text-rose-400' : day === '토' ? 'text-indigo-400' : 'text-slate-400'}`}>
                  {day}
                </div>
              ))}
              
              {daysArray.map((cell, idx) => {
                const isSelected = selectedDate.getDate() === cell.day && 
                                   selectedDate.getMonth() === cell.date.getMonth() && 
                                   selectedDate.getFullYear() === cell.date.getFullYear();
                const isToday = new Date().toDateString() === cell.date.toDateString();
                
                let textColor = 'text-slate-700';
                if (!cell.isCurrentMonth) {
                  textColor = 'text-slate-300 opacity-40';
                } else if (cell.date.getDay() === 0) {
                  textColor = 'text-rose-500';
                } else if (cell.date.getDay() === 6) {
                  textColor = 'text-indigo-500';
                }

                return (
                  <button
                    key={idx}
                    onClick={() => setSelectedDate(cell.date)}
                    className={`text-xs h-9 flex flex-col items-center justify-center rounded-lg relative transition-all cursor-pointer ${
                      isSelected 
                        ? 'bg-indigo-600 text-white shadow-md shadow-indigo-100 font-bold hover:bg-indigo-700' 
                        : 'hover:bg-slate-50 text-slate-700'
                    } ${textColor}`}
                    id={`calendar-day-${cell.day}`}
                  >
                    <span>{cell.day}</span>
                    {isToday && !isSelected && (
                      <span className="absolute bottom-1 w-1 h-1 bg-indigo-500 rounded-full"></span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-auto p-4 bg-slate-50 rounded-2xl border border-slate-100 hidden lg:block">
            <p className="text-xs font-bold text-slate-400 mb-1 flex items-center gap-1 uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5 text-indigo-500 animate-pulse" /> Tips
            </p>
            <p className="text-xs leading-relaxed text-slate-500 font-medium">
              달력에서 날짜를 클릭하면 해당 일자의 나이스 급식 식단 리스트와 함께 구글 Gemini 가 생성하는 감성 만점 유쾌한 급식 한줄평을 확인할 수 있어요!
            </p>
          </div>
        </aside>

        {/* Main Content Pane: Menu & Gemini Review */}
        <section className="flex-1 p-6 sm:p-10 flex flex-col gap-6 lg:overflow-y-auto">
          
          {/* Day & Meal Code Selection */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div className="flex flex-col gap-1">
              <h3 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
                {formatDateLabel(selectedDate)}
              </h3>
              {activeMeal && (
                <p className="text-sm font-semibold text-slate-500 flex items-center gap-1.5">
                  <Flame className="w-4 h-4 text-amber-500" />
                  오늘의 식단 총 칼로리: <span className="font-extrabold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md">{activeMeal.calorie}</span>
                </p>
              )}
            </div>
            
            {/* Meal Type Select Buttons (조식, 중식, 석식) */}
            <div className="flex bg-slate-100 p-1 rounded-xl self-start md:self-auto border border-slate-200 shadow-inner">
              {[
                { code: '1', name: '조식 ☀️' },
                { code: '2', name: '중식 🍔' },
                { code: '3', name: '석식 🌙' }
              ].map((type) => {
                const hasMealType = meals.some(m => m.mealCode === type.code);
                const isCurrent = selectedMealCode === type.code;
                return (
                  <button
                    key={type.code}
                    onClick={() => setSelectedMealCode(type.code)}
                    className={`px-4 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                      isCurrent 
                        ? 'bg-white text-slate-900 shadow-sm' 
                        : 'text-slate-500 hover:text-slate-800'
                    } ${!hasMealType && !loading ? 'opacity-50' : ''}`}
                    id={`meal-type-button-${type.code}`}
                  >
                    {type.name}
                  </button>
                );
              })}
            </div>
          </div>

          {loading ? (
            /* Loading State Skeleton */
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 flex-1 items-stretch animate-pulse">
              <div className="bg-white rounded-3xl p-8 border border-slate-100 h-80 flex flex-col gap-4">
                <div className="w-1/3 h-6 bg-slate-200 rounded-lg"></div>
                <div className="w-full h-px bg-slate-100"></div>
                <div className="flex-1 flex flex-col gap-3 justify-center">
                  <div className="w-3/4 h-5 bg-slate-100 rounded"></div>
                  <div className="w-5/6 h-5 bg-slate-100 rounded"></div>
                  <div className="w-2/3 h-5 bg-slate-100 rounded"></div>
                  <div className="w-1/2 h-5 bg-slate-100 rounded"></div>
                </div>
              </div>
              <div className="bg-slate-200 rounded-3xl h-80"></div>
            </div>
          ) : error ? (
            /* Error State Block */
            <div className="flex-1 bg-white border border-slate-150 rounded-3xl p-10 flex flex-col items-center justify-center text-center gap-4">
              <div className="w-12 h-12 bg-rose-50 text-rose-500 rounded-full flex items-center justify-center">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div>
                <h4 className="font-bold text-slate-800 text-lg">식단 조회를 완료하지 못했습니다</h4>
                <p className="text-slate-500 text-sm mt-1 max-w-md">{error}</p>
              </div>
              <button 
                onClick={() => setSelectedDate(new Date(selectedDate))}
                className="mt-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-4 py-2 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                id="retry-fetch-meals"
              >
                <RotateCw className="w-3.5 h-3.5" /> 다시 시도
              </button>
            </div>
          ) : !activeMeal ? (
            /* No Meal Day State */
            <div className="flex-1 bg-white border border-slate-100 rounded-3xl p-10 flex flex-col items-center justify-center text-center gap-4 min-h-80">
              <div className="w-14 h-14 bg-indigo-50 text-indigo-500 rounded-2xl flex items-center justify-center">
                <Coffee className="w-8 h-8" />
              </div>
              <div>
                <h4 className="font-bold text-slate-800 text-lg">식단 정보가 등록되어 있지 않습니다</h4>
                <p className="text-slate-400 text-xs mt-1 max-w-md">주말, 공휴일, 방학 기간이거나 학교 식단 데이터가 업로드되지 않았을 수 있습니다.</p>
              </div>
              <div className="bg-indigo-50/50 rounded-2xl p-4 border border-indigo-50 max-w-lg mt-2">
                <p className="text-xs text-indigo-600 font-semibold italic flex items-center justify-center gap-1 mb-1">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-500" /> 주말 소식 한마디
                </p>
                <p className="text-xs text-slate-600 leading-relaxed font-medium">
                  "오늘은 학교 급식이 쉬는 날입니다! 푹 쉬고 맛있는 것 챙겨 먹으며 충전하는 주말 보내세요. 월요일 건강한 모습으로 다시 만나요! ☘️"
                </p>
              </div>
            </div>
          ) : (
            /* Meal and AI review Display Card */
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
              
              {/* Menu List Detail Card */}
              <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-sm border border-slate-100 flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-2 mb-6">
                    <div className="w-8 h-8 bg-orange-100 rounded-lg flex items-center justify-center text-orange-600">
                      <Utensils className="w-4 h-4" />
                    </div>
                    <h4 className="font-bold text-base text-slate-800">급식 식단표 상세</h4>
                  </div>
                  
                  <ul className="flex flex-col gap-3.5" id="meal-dishes-list">
                    {activeMeal.dishes.map((dish, idx) => {
                      const tag = getDishTag(dish);
                      return (
                        <li key={idx} className="flex justify-between items-center pb-3 border-b border-slate-50 last:border-b-0 last:pb-0">
                          <span className="text-slate-700 text-sm font-semibold">{dish}</span>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full ${tag.className}`}>
                            {tag.text}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                {/* Micro calorie summary indicator inside card */}
                <div className="mt-6 pt-4 border-t border-slate-100 text-slate-400 text-[11px] flex justify-between items-center">
                  <span className="font-medium">나이스 공공데이터제공포털 연계</span>
                  <span className="font-bold text-slate-600">{activeMeal.mealName}</span>
                </div>
              </div>

              {/* AI Gemini Review & Stats Card */}
              <div className="flex flex-col gap-6">
                
                {/* AI Review Glowing Card */}
                <div className="bg-gradient-to-br from-indigo-600 to-violet-700 rounded-3xl p-6 sm:p-8 shadow-xl shadow-indigo-100 relative overflow-hidden flex-1 flex flex-col justify-between min-h-[220px]">
                  
                  {/* Decorative Abstract background circles */}
                  <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full -mr-16 -mt-16 blur-2xl"></div>
                  <div className="absolute bottom-0 left-0 w-24 h-24 bg-indigo-400/20 rounded-full -ml-12 -mb-12 blur-xl"></div>
                  
                  <div className="relative z-10 flex flex-col h-full justify-between gap-4">
                    
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 bg-white/20 rounded-lg flex items-center justify-center">
                          <Sparkles className="w-4 h-4 text-white animate-pulse" />
                        </div>
                        <h4 className="font-bold text-base text-white">AI Gemini 한줄평</h4>
                      </div>
                      
                      <button 
                        onClick={() => generateGeminiReview(true)}
                        disabled={generatingReview}
                        className="p-1.5 bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors cursor-pointer disabled:opacity-40"
                        title="AI 한줄평 다시 만들기"
                        id="regenerate-review-button"
                      >
                        <RotateCw className={`w-3.5 h-3.5 ${generatingReview ? 'animate-spin' : ''}`} />
                      </button>
                    </div>

                    {generatingReview ? (
                      /* Gemini Generating Screen */
                      <div className="bg-white/10 backdrop-blur-md rounded-2xl p-6 border border-white/15 flex-1 flex flex-col items-center justify-center gap-3">
                        <RotateCw className="w-6 h-6 text-indigo-200 animate-spin" />
                        <p className="text-xs font-semibold text-indigo-100 animate-pulse">
                          급식을 더 맛있게 분석하는 중...
                        </p>
                      </div>
                    ) : reviewError ? (
                      /* Gemini Key or General Error Block */
                      <div className="bg-white/10 backdrop-blur-md rounded-2xl p-5 border border-white/15 flex-1 flex flex-col justify-center gap-3">
                        {reviewError.error === 'API_KEY_MISSING' ? (
                          <div className="flex flex-col gap-2">
                            <p className="text-xs text-rose-200 font-bold flex items-center gap-1.5">
                              <AlertCircle className="w-4 h-4 text-rose-300" /> Gemini API 키 필요
                            </p>
                            <p className="text-[11px] text-white/80 leading-relaxed font-medium">
                              {reviewError.message || 'AI Studio의 Secrets 패널에서 GEMINI_API_KEY를 추가해주세요.'}
                            </p>
                          </div>
                        ) : (
                          <div>
                            <p className="text-xs text-rose-200 font-bold flex items-center gap-1.5">
                              <AlertCircle className="w-4 h-4 text-rose-300" /> 한줄평 생성 실패
                            </p>
                            <p className="text-[11px] text-white/80 leading-relaxed">
                              {reviewError.message || 'Gemini 서버에서 한줄평을 생성하는 과정에 에러가 생겼습니다.'}
                            </p>
                          </div>
                        )}
                        <button 
                          onClick={() => generateGeminiReview(true)}
                          className="bg-white text-indigo-700 hover:bg-indigo-50 text-[10px] font-bold py-1 px-3 rounded-lg transition-colors cursor-pointer self-start"
                        >
                          다시 요청하기
                        </button>
                      </div>
                    ) : (
                      /* Success Gemini Review Screen */
                      <div className="bg-white/10 backdrop-blur-md rounded-2xl p-5 border border-white/15 flex-1 flex items-center justify-center">
                        <p className="text-sm sm:text-base font-semibold text-white leading-relaxed text-center" id="gemini-review-text">
                          {review ? `"${review}"` : '"식단을 분석하는 중입니다..."'}
                        </p>
                      </div>
                    )}

                    <div className="flex items-center justify-between text-white/70 text-[10px]">
                      <span className="font-semibold tracking-wider">POWERED BY GEMINI 3.5 FLASH</span>
                      <div className="flex gap-1">
                        <div className="w-1 h-1 bg-white rounded-full opacity-40"></div>
                        <div className="w-1 h-1 bg-white rounded-full opacity-40"></div>
                        <div className="w-1 h-1 bg-white rounded-full opacity-40"></div>
                      </div>
                    </div>

                  </div>
                </div>

                {/* Nutritional Stats Summary Row */}
                <div className="bg-white border border-slate-200 rounded-3xl p-5 flex justify-around items-center shadow-sm">
                  <div className="text-center">
                    <p className="text-[10px] text-slate-400 font-extrabold mb-1 uppercase tracking-wider flex items-center gap-1 justify-center">
                      <Scale className="w-3 h-3 text-slate-400" /> CARB
                    </p>
                    <p className="text-base font-extrabold text-slate-800" id="nutrition-carb">{activeMeal.nutrition.carb}</p>
                  </div>
                  <div className="w-px h-8 bg-slate-100"></div>
                  <div className="text-center">
                    <p className="text-[10px] text-slate-400 font-extrabold mb-1 uppercase tracking-wider flex items-center gap-1 justify-center">
                      <Heart className="w-3 h-3 text-rose-400" /> PROT
                    </p>
                    <p className="text-base font-extrabold text-slate-800" id="nutrition-prot">{activeMeal.nutrition.protein}</p>
                  </div>
                  <div className="w-px h-8 bg-slate-100"></div>
                  <div className="text-center">
                    <p className="text-[10px] text-slate-400 font-extrabold mb-1 uppercase tracking-wider flex items-center gap-1 justify-center">
                      <Flame className="w-3 h-3 text-amber-400" /> FAT
                    </p>
                    <p className="text-base font-extrabold text-slate-800" id="nutrition-fat">{activeMeal.nutrition.fat}</p>
                  </div>
                </div>

              </div>

            </div>
          )}

        </section>

      </main>

      {/* Footer Section */}
      <footer className="h-12 bg-slate-100 border-t border-slate-200 px-6 sm:px-10 flex items-center justify-between shrink-0">
        <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">
          © {new Date().getFullYear()} MEAL AI SERVICES • POWERED BY NEIS & GOOGLE GEMINI
        </p>
        <span className="text-[9px] font-bold text-slate-400 bg-slate-200 px-2 py-0.5 rounded-full">v1.5.0-STABLE</span>
      </footer>

    </div>
  );
}
