import { InputModel } from './../models/historicData';
import { Injectable } from '@angular/core';
import { InvestmentModel } from '../models/InvestmentModel';
import { HistoricData } from '../models/historicData';
import { HttpClient } from '@angular/common/http';
import { SelicArray } from './../models/SelicArray';
import { ActivatedRoute } from '@angular/router';

@Injectable({
  providedIn: 'root'
})
export class FixedInvestimentsServiceService {

  model = new InputModel()

  total: number = 0 /// total acumulado
  lastMonthTax: number = 0 /// ultimo rendimento mensal
  currentSelic: number = 0
  currentCdi: number = 0
  selicDate: string = ''
  cdiDate: string = ''
  ratesLoading: boolean = true
  ratesError: boolean = false
  investimentsByMonth = false

  constructor(private httpClient: HttpClient) {

    this.loadCurrentRates()
  }

  calcFixedInvestment(inputModel: InputModel) : HistoricData[] {

    var historicData = []

    var currentDueDate: number = 0
    var currentTaxValue: number = 0

    if (inputModel.dueDateType == "ano") {
      currentDueDate = (inputModel.dueDate) * 12
    } else {
      currentDueDate = inputModel.dueDate
    }

    if (inputModel.taxType == "ano") {
      currentTaxValue = inputModel.taxValue / 12
    } else {
      currentTaxValue = inputModel.taxValue
    }

    for (var i : number = 0 ; i < currentDueDate + 1; i++) {

      if (i===0) {
        var data : HistoricData = {
          'currentMonth' : this.returnDate(i, inputModel.initialDate),
          'currentTax' : 0,
          'currentTotalWithTax' : inputModel.initialValue,
          'currentTotalWithoutTax' : inputModel.initialValue,
          'totalTax': 0,
          'monthInvestment': 0
        }
        historicData.push(data)
      } else {

        var currentTax = (historicData[i-1].currentTotalWithTax / 100) * currentTaxValue

        var totalTax = currentTax + historicData[i-1].totalTax;

        var currentTotalWithTax = (historicData[i-1].currentTotalWithTax + currentTax) + inputModel.monthlyValue
        var currentTotalWithoutTax = (historicData[i-1].currentTotalWithoutTax) + inputModel.monthlyValue

        var data : HistoricData = {
          'currentMonth' : this.returnDate(i, inputModel.initialDate),
          'currentTax' : currentTax,
          'currentTotalWithTax' : currentTotalWithTax,
          'currentTotalWithoutTax' : currentTotalWithoutTax,
          'totalTax': totalTax,
          'monthInvestment': inputModel.monthlyValue
        }

        historicData.push(data)
      }
    }

    return historicData

  }

  recalculateInvestedValue(historic: HistoricData[], editedIndex: number, newValue: number, inputModel: InputModel = this.model): HistoricData[] {
    if (!historic || historic.length === 0) {
      return []
    }

    const config = inputModel ?? this.model
    const monthlyTax = config.taxType === 'ano' ? config.taxValue / 12 : config.taxValue
    const recalculated = historic.map(item => ({ ...item }))

    if (editedIndex < 0 || editedIndex >= recalculated.length) {
      return recalculated
    }

    recalculated[editedIndex].monthInvestment = Number(newValue)

    const initialValue = config.initialValue ?? 0
    recalculated[0] = {
      ...recalculated[0],
      currentMonth: this.returnDate(0, config.initialDate),
      currentTax: 0,
      currentTotalWithTax: initialValue,
      currentTotalWithoutTax: initialValue,
      totalTax: 0,
      monthInvestment: 0
    }

    for (let i = 1; i < recalculated.length; i++) {
      const previous = recalculated[i - 1]
      const monthInvestment = recalculated[i].monthInvestment ?? config.monthlyValue
      const currentTax = (previous.currentTotalWithTax / 100) * monthlyTax
      const totalTax = previous.totalTax + currentTax
      const currentTotalWithoutTax = previous.currentTotalWithoutTax + monthInvestment
      const currentTotalWithTax = previous.currentTotalWithTax + currentTax + monthInvestment

      recalculated[i] = {
        ...recalculated[i],
        currentMonth: this.returnDate(i, config.initialDate),
        currentTax,
        currentTotalWithoutTax,
        totalTax,
        currentTotalWithTax,
        monthInvestment: monthInvestment
      }
    }

    return recalculated
  }

  returnDate(pos: number, initialDate: string) : string {
    var today = new Date(initialDate)
    var date = new Date(today.setMonth(today.getMonth() + pos)).toISOString()
    //console.log(date)
    return date
  }

  getTotalCalculed(tax: number, valueTotal: number, months: number, dueDateType: string) {

    if (dueDateType == "ano") {
      months = months * 12
    }

    var taxByMonth = this.getTotalWithImpost(months * 30)
    var x = (tax/100) * taxByMonth

    return this.formatValue(valueTotal - x, true) + ' (descontando impostos -' + this.getTotalWithImpost(months * 30) + '%)'
  }

  getTotalWithImpost(days: number) {
    if (days > 720) {
      return 15
    } else if (days >= 361 && days <= 720 ) {
      return 17.5
    } else if (days >= 181 && days <= 360 ) {
      return 20
    } else if (days <= 180) {
      return 22.5
    }
    return 0
  }

  formatValue(number:number, showSign: boolean = true) {
    if (showSign) {
      return number.toLocaleString('pt-br',{style: 'currency', currency: 'BRL', minimumFractionDigits: 2, currencyDisplay: 'narrowSymbol'});
    }

    return new Intl.NumberFormat('de-DE', {
      style: 'currency',
      currency: 'EUR',
      currencyDisplay: "code"
    })
    .format(number)
    .replace("EUR", "")
    .trim()
  }


  /**
   * Busca CDI e Selic direto na API pública do Banco Central (SGS).
   * Não usa mais o proxy "/api/..." do ambiente de desenvolvimento,
   * que não existe no GitHub Pages/Firebase e fazia a taxa sumir em produção.
   * Séries: 4389 = CDI anualizado (base 252), 432 = meta Selic.
   */
  loadCurrentRates() {
    this.ratesLoading = true
    this.ratesError = false

    let pending = 2
    let failures = 0
    const done = (failed: boolean) => {
      if (failed) failures++
      pending--
      if (pending === 0) {
        this.ratesLoading = false
        this.ratesError = failures === 2
      }
    }

    const fetchSeries = (
      series: number,
      apply: (value: number, date: string) => void,
      fallbackUrl: string
    ) => {
      const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${series}/dados/ultimos/1?formato=json`
      this.httpClient.get<Array<{ data: string, valor: string }>>(url).subscribe({
        next: (result) => {
          const last = result && result[0]
          const value = last ? Number(last.valor) : NaN
          if (!isNaN(value) && value > 0) {
            apply(Number(value.toFixed(2)), last.data)
            done(false)
          } else {
            this.fetchRateFallback(fallbackUrl, apply, done)
          }
        },
        error: () => this.fetchRateFallback(fallbackUrl, apply, done)
      })
    }

    fetchSeries(
      4389,
      (value, date) => { this.currentCdi = value; this.cdiDate = date },
      'https://brasilapi.com.br/api/taxas/v1/cdi'
    )
    fetchSeries(
      432,
      (value, date) => { this.currentSelic = value; this.selicDate = date },
      'https://brasilapi.com.br/api/taxas/v1/selic'
    )
  }

  private fetchRateFallback(
    url: string,
    apply: (value: number, date: string) => void,
    done: (failed: boolean) => void
  ) {
    this.httpClient.get<{ valor: number }>(url).subscribe({
      next: (result) => {
        const value = Number(result?.valor)
        if (!isNaN(value) && value > 0) {
          apply(Number(value.toFixed(2)), '')
          done(false)
        } else {
          done(true)
        }
      },
      error: () => done(true)
    })
  }

  /** Compatibilidade com chamadas antigas. */
  getApiSelic(_url?: string) {
    this.loadCurrentRates()
  }

}
