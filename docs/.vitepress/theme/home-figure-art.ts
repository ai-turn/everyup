// 첫 화면 그림의 SVG와 CSS. VitePress는 모든 CSS를 한 파일로 묶어 모든 쪽에 싣기 때문에, 이 그림의 CSS는 <style>로 그림과 함께 넣는다.
import css from './home-figure.css?inline'
import svg from './home-figure.svg?raw' // docs/scripts/home-figure.py가 만든다

export default `<style>${css}</style>${svg}`
