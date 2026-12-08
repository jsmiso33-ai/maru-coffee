-- 원두 경매: 무작위 세 자리 코드 대신 진행자가 놓는 순서대로 1·2·3… 컵 번호를 쓴다
-- (기존 세 자리 코드도 그대로 허용) Supabase SQL Editor에 붙여넣고 Run. 여러 번 실행해도 안전하다.
alter table public.auction_lots drop constraint if exists auction_lots_code_check;
alter table public.auction_lots add constraint auction_lots_code_check check (code ~ '^[1-9][0-9]{0,2}$');
